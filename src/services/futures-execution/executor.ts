import { BinanceFuturesClient } from "../binance-futures/client.js";
import { normalizeFuturesSymbol, parseRequiredNumber } from "../binance-futures/normalizer.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";
import { FuturesTradeSide } from "../../types/futuresAnalysis.js";
import {
    FuturesAccountBalanceRecord,
    FuturesExecutionAuditRecord,
    FuturesExecutionAccountSnapshot,
    FuturesExecutionMode,
    FuturesExecutionOrderRecord,
    FuturesExecutionPolicy,
    FuturesExecutionRequest,
    FuturesExecutionResult,
    FuturesExecutionStatus,
} from "../../types/futuresExecution.js";
import { BinanceFuturesExecutionClient } from "./client.js";

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

type FuturesExecutionDependencies = {
    repository?: FuturesMonitorRepository;
    publicClient?: BinanceFuturesClient;
    executionClient?: BinanceFuturesExecutionClient;
    fetchFn?: FetchLike;
    env?: NodeJS.ProcessEnv;
};

type FuturesSymbolContext = {
    symbol: string;
    stepSize: number;
    minQty?: number;
    minNotional?: number;
    tickSize?: number;
};

class ExecutionBlockedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ExecutionBlockedError";
    }
}

export function resolveFuturesExecutionPolicy(env: NodeJS.ProcessEnv = process.env): FuturesExecutionPolicy {
    const rawMode = normalizeMode(env.BINANCE_FUTURES_EXECUTION_MODE);
    const hasCredentials = Boolean(env.BINANCE_API_KEY?.trim() && env.BINANCE_API_SECRET?.trim());
    const liveKillSwitch = env.BINANCE_FUTURES_LIVE_KILL_SWITCH === "true";

    if (rawMode === "testnet") {
        return {
            mode: "testnet",
            allowed: true,
            baseUrl: env.BINANCE_FUTURES_TESTNET_BASE_URL?.trim() || "https://testnet.binancefuture.com",
            liveExecutionEnabled: false,
            liveKillSwitch: false,
            hasCredentials
        };
    }

    if (rawMode === "live") {
        const liveExecutionEnabled = env.BINANCE_FUTURES_ENABLE_LIVE_EXECUTION === "true";
        return {
            mode: "live",
            allowed: liveExecutionEnabled && !liveKillSwitch,
            baseUrl: env.BINANCE_FUTURES_LIVE_BASE_URL?.trim() || env.BINANCE_FUTURES_BASE_URL?.trim() || "https://fapi.binance.com",
            liveExecutionEnabled,
            liveKillSwitch,
            hasCredentials,
            maxDailyLossUsd: parseOptionalPositiveNumber(env.BINANCE_FUTURES_LIVE_MAX_DAILY_LOSS_USD),
            reason: !liveExecutionEnabled
                ? "live execution is disabled until BINANCE_FUTURES_ENABLE_LIVE_EXECUTION=true is set"
                : liveKillSwitch
                    ? "live execution kill switch is enabled"
                    : undefined
        };
    }

    return {
        mode: "disabled",
        allowed: false,
        baseUrl: "",
        liveExecutionEnabled: false,
        liveKillSwitch: false,
        hasCredentials,
        reason: "set BINANCE_FUTURES_EXECUTION_MODE=testnet to enable sandbox execution"
    };
}

export async function getFuturesExecutionStatus(
    dependencies: FuturesExecutionDependencies = {}
): Promise<FuturesExecutionStatus> {
    const env = dependencies.env ?? process.env;
    const policy = resolveFuturesExecutionPolicy(env);
    const warnings: string[] = [];
    const status: FuturesExecutionStatus = {
        checkedAt: new Date().toISOString(),
        policy,
        warnings
    };

    if (!policy.allowed) {
        if (policy.reason) warnings.push(policy.reason);
        if (!policy.hasCredentials) warnings.push("Binance API key and secret are required for execution");
        return status;
    }

    const client = dependencies.executionClient ?? new BinanceFuturesExecutionClient({
        baseUrl: policy.baseUrl,
        apiKey: env.BINANCE_API_KEY,
        apiSecret: env.BINANCE_API_SECRET,
        fetchFn: dependencies.fetchFn
    });

    try {
        status.account = await loadExecutionAccountSnapshot(client);
    } catch (error) {
        warnings.push(errorMessage(error));
    }

    return status;
}

export async function executeFuturesTestnetPosition(
    options: FuturesExecutionRequest,
    dependencies: FuturesExecutionDependencies = {}
): Promise<FuturesExecutionResult> {
    return executeFuturesPosition("testnet", options, dependencies);
}

export async function executeFuturesLivePosition(
    options: FuturesExecutionRequest,
    dependencies: FuturesExecutionDependencies = {}
): Promise<FuturesExecutionResult> {
    return executeFuturesPosition("live", options, dependencies);
}

async function executeFuturesPosition(
    expectedMode: "testnet" | "live",
    options: FuturesExecutionRequest,
    dependencies: FuturesExecutionDependencies = {}
): Promise<FuturesExecutionResult> {
    const env = dependencies.env ?? process.env;
    const repository = dependencies.repository ?? new FuturesMonitorRepository();
    const auditPosition = await repository.getPosition(options.positionId).catch(() => undefined);
    const auditSymbol = auditPosition?.symbol;
    const policy = resolveFuturesExecutionPolicy(env);
    const executionLabel = expectedMode === "live" ? "live" : "testnet";
    const unsupportedModeMessage = `binanceFuturesExecute${expectedMode === "live" ? "Live" : "Testnet"}Signal only supports BINANCE_FUTURES_EXECUTION_MODE=${expectedMode}`;

    if (!policy.allowed) {
        await recordBlockedExecution(repository, {
            action: "EXECUTION",
            outcome: "BLOCKED",
            mode: policy.mode,
            symbol: auditSymbol,
            positionId: options.positionId,
            message: policy.reason ?? "Futures execution is disabled",
            request: summarizeExecutionRequest(options),
            error: policy.reason
        });
        throw new Error(policy.reason ?? "Futures execution is disabled");
    }

    if (!policy.hasCredentials) {
        await recordBlockedExecution(repository, {
            action: "EXECUTION",
            outcome: "BLOCKED",
            mode: policy.mode,
            symbol: auditSymbol,
            positionId: options.positionId,
            message: "Binance API key and secret are required for futures execution",
            request: summarizeExecutionRequest(options),
            error: "Binance API key and secret are required for futures execution"
        });
        throw new Error("Binance API key and secret are required for futures execution");
    }

    if (policy.mode !== expectedMode) {
        await recordBlockedExecution(repository, {
            action: "EXECUTION",
            outcome: "BLOCKED",
            mode: policy.mode,
            symbol: auditSymbol,
            positionId: options.positionId,
            message: unsupportedModeMessage,
            request: summarizeExecutionRequest(options),
            error: unsupportedModeMessage
        });
        throw new Error(unsupportedModeMessage);
    }

    const publicClient = dependencies.publicClient ?? new BinanceFuturesClient({
        baseUrl: policy.baseUrl,
        fetchFn: dependencies.fetchFn
    });
    const executionClient = dependencies.executionClient ?? new BinanceFuturesExecutionClient({
        baseUrl: policy.baseUrl,
        apiKey: env.BINANCE_API_KEY,
        apiSecret: env.BINANCE_API_SECRET,
        fetchFn: dependencies.fetchFn
    });
    let executionSymbol: string | undefined;
    let analysisId: string | undefined;

    try {
        const position = await repository.getPosition(options.positionId);
        if (!position) {
            throw new Error(`Position not found: ${options.positionId}`);
        }

        if (position.status !== "OPEN") {
            throw new Error(`Position is not open: ${options.positionId}`);
        }

        const analysis = await repository.getAnalysis(position.analysisId);
        if (!analysis) {
            throw new Error(`Analysis not found for position: ${position.analysisId}`);
        }

        executionSymbol = position.symbol;
        analysisId = analysis.id;

        if (expectedMode === "live") {
            const livePrerequisiteMessage = await ensureLiveTestnetPrerequisite(repository, position.id);
            if (livePrerequisiteMessage) {
                await recordBlockedExecution(repository, {
                    action: "EXECUTION",
                    outcome: "BLOCKED",
                    mode: policy.mode,
                    symbol: position.symbol,
                    positionId: position.id,
                    analysisId: analysis.id,
                    message: livePrerequisiteMessage,
                    request: summarizeExecutionRequest(options),
                    error: livePrerequisiteMessage
                });
            }
        }

        const context = await loadSymbolContext(publicClient, position.symbol);
        const markPrice = await loadMarkPrice(publicClient, position.symbol);
        const leverage = options.leverage ?? position.leverage;
        const requestedStopPrice = options.stopPrice ?? position.invalidationPrice;
        const requestedTakeProfitPrice = options.takeProfitPrice ?? position.target1;
        const quantity = calculateExecutableQuantity(options.marginUsd, leverage, markPrice, context);

        const account = await loadExecutionAccountSnapshot(executionClient);

        if (options.marginUsd > account.availableBalance) {
            await recordBlockedExecution(repository, {
                action: "EXECUTION",
                outcome: "BLOCKED",
                mode: policy.mode,
                symbol: position.symbol,
                positionId: position.id,
                analysisId: analysis.id,
                message: `Requested margin ${options.marginUsd} exceeds available futures balance ${account.availableBalance}`,
                request: summarizeExecutionRequest(options),
                result: {
                    account: summarizeAccountSnapshot(account)
                },
                error: `Requested margin ${options.marginUsd} exceeds available futures balance ${account.availableBalance}`
            });
        }

        if (leverage < 1) {
            await recordBlockedExecution(repository, {
                action: "EXECUTION",
                outcome: "BLOCKED",
                mode: policy.mode,
                symbol: position.symbol,
                positionId: position.id,
                analysisId: analysis.id,
                message: "leverage must be positive",
                request: summarizeExecutionRequest(options),
                error: "leverage must be positive"
            });
        }

        if (expectedMode === "live" && leverage !== position.leverage) {
            await recordBlockedExecution(repository, {
                action: "EXECUTION",
                outcome: "BLOCKED",
                mode: policy.mode,
                symbol: position.symbol,
                positionId: position.id,
                analysisId: analysis.id,
                message: `Live execution leverage ${leverage}x must match the validated paper leverage ${position.leverage}x`,
                request: summarizeExecutionRequest(options),
                error: `Live execution leverage ${leverage}x must match the validated paper leverage ${position.leverage}x`
            });
        }

        if (expectedMode === "live" && policy.maxDailyLossUsd !== undefined) {
            const dailyLoss = await calculateLiveDailyLoss(repository, account.walletBalance);
            if (dailyLoss.dailyLossUsd >= policy.maxDailyLossUsd) {
                await recordBlockedExecution(repository, {
                    action: "EXECUTION",
                    outcome: "BLOCKED",
                    mode: policy.mode,
                    symbol: position.symbol,
                    positionId: position.id,
                    analysisId: analysis.id,
                    message: `Live execution blocked: daily loss ${dailyLoss.dailyLossUsd} exceeds limit ${policy.maxDailyLossUsd}`,
                    request: summarizeExecutionRequest(options),
                    result: {
                        account: summarizeAccountSnapshot(account),
                        dailyLossUsd: dailyLoss.dailyLossUsd,
                        dailyLossBaselineWalletBalance: dailyLoss.baselineWalletBalance,
                        maxDailyLossUsd: policy.maxDailyLossUsd
                    },
                    error: `Live execution blocked: daily loss ${dailyLoss.dailyLossUsd} exceeds limit ${policy.maxDailyLossUsd}`
                });
            }
        }

        const existingPosition = await executionClient.positionRisk(position.symbol);
        const existingExposure = existingPosition.filter((item) => parseRequiredNumber(item.positionAmt) !== 0);
        if (existingExposure.length > 0) {
            await recordBlockedExecution(repository, {
                action: "EXECUTION",
                outcome: "BLOCKED",
                mode: policy.mode,
                symbol: position.symbol,
                positionId: position.id,
                analysisId: analysis.id,
                message: `Futures position already exists for ${position.symbol}; close it before executing the paper signal on ${executionLabel} execution`,
                request: summarizeExecutionRequest(options),
                result: {
                    account: summarizeAccountSnapshot(account)
                },
                error: `Futures position already exists for ${position.symbol}; close it before executing the paper signal on ${executionLabel} execution`
            });
        }

        if (expectedMode === "live" && options.placeProtectionOrders === false) {
            await recordBlockedExecution(repository, {
                action: "EXECUTION",
                outcome: "BLOCKED",
                mode: policy.mode,
                symbol: position.symbol,
                positionId: position.id,
                analysisId: analysis.id,
                message: "Live execution requires stop-market and take-profit-market protection orders",
                request: summarizeExecutionRequest(options),
                error: "Live execution requires stop-market and take-profit-market protection orders"
            });
        }

        const warnings: string[] = [];
        if (markPrice !== position.entryPrice) {
            warnings.push(`execution mark price ${markPrice} differs from paper entry ${position.entryPrice}`);
        }

        await recordExecutionAudit(repository, {
            action: "EXECUTION",
            outcome: "STARTED",
            mode: policy.mode,
            symbol: position.symbol,
            positionId: position.id,
            analysisId: analysis.id,
            message: `Starting ${executionLabel} execution for ${position.symbol}`,
            request: summarizeExecutionRequest(options)
        });

        await ignoreNoop(executionClient.changePositionMode(false));
        await ignoreNoop(executionClient.changeMarginType(position.symbol, "ISOLATED"));
        await ignoreNoop(executionClient.changeLeverage(position.symbol, leverage));

        const entryOrder = await executionClient.newOrder({
            symbol: position.symbol,
            side: position.side === "LONG" ? "BUY" : "SELL",
            type: "MARKET",
            quantity,
            newOrderRespType: "RESULT",
            positionSide: "BOTH"
        });

        const orders: FuturesExecutionOrderRecord[] = [
            {
                kind: "ENTRY",
                order: entryOrder
            }
        ];

        if (options.placeProtectionOrders !== false || expectedMode === "live") {
            const protectiveSide = position.side === "LONG" ? "SELL" : "BUY";
            const stopOrder = await executionClient.newOrder({
                symbol: position.symbol,
                side: protectiveSide,
                type: "STOP_MARKET",
                stopPrice: requestedStopPrice,
                closePosition: true,
                reduceOnly: true,
                workingType: "MARK_PRICE",
                positionSide: "BOTH"
            });
            const takeProfitOrder = await executionClient.newOrder({
                symbol: position.symbol,
                side: protectiveSide,
                type: "TAKE_PROFIT_MARKET",
                stopPrice: requestedTakeProfitPrice,
                closePosition: true,
                reduceOnly: true,
                workingType: "MARK_PRICE",
                positionSide: "BOTH"
            });

            orders.push(
                { kind: "STOP", order: stopOrder },
                { kind: "TAKE_PROFIT", order: takeProfitOrder }
            );
        } else {
            warnings.push("protection orders were skipped by request");
        }

        const result: FuturesExecutionResult = {
            status: "executed",
            mode: policy.mode,
            checkedAt: new Date().toISOString(),
            symbol: position.symbol,
            side: position.side,
            positionId: position.id,
            analysisId: analysis.id,
            leverage,
            marginUsd: options.marginUsd,
            quantity,
            markPrice,
            requestedStopPrice,
            requestedTakeProfitPrice,
            account,
            policy,
            warnings,
            orders
        };

        await recordExecutionAudit(repository, {
            action: "EXECUTION",
            outcome: "SUCCEEDED",
            mode: policy.mode,
            symbol: position.symbol,
            positionId: position.id,
            analysisId: analysis.id,
            message: `Executed ${executionLabel} position for ${position.symbol}`,
            request: summarizeExecutionRequest(options),
            result: summarizeExecutionResult(result)
        });

        return result;
    } catch (error) {
        if (error instanceof ExecutionBlockedError) {
            throw error;
        }

        await recordExecutionAudit(repository, {
            action: "EXECUTION",
            outcome: "FAILED",
            mode: policy.mode,
            symbol: executionSymbol,
            positionId: options.positionId,
            analysisId,
            message: `Execution failed for ${options.positionId}`,
            request: summarizeExecutionRequest(options),
            error: errorMessage(error)
        });
        throw error;
    }
}

async function loadExecutionAccountSnapshot(client: BinanceFuturesExecutionClient): Promise<FuturesExecutionAccountSnapshot> {
    const [balance, accountInfo, positions] = await Promise.all([
        client.balance(),
        client.accountInfo(),
        client.positionRisk()
    ]);

    const usdtBalance = pickBalance(balance, "USDT");
    const totalWalletBalance = parseRequiredNumber(accountInfo.totalWalletBalance);
    const totalMarginBalance = parseRequiredNumber(accountInfo.totalMarginBalance);
    const totalUnrealizedProfit = parseRequiredNumber(accountInfo.totalUnrealizedProfit);

    return {
        availableBalance: parseRequiredNumber(usdtBalance?.availableBalance ?? accountInfo.availableBalance),
        walletBalance: parseRequiredNumber(usdtBalance?.balance ?? totalWalletBalance),
        marginBalance: parseRequiredNumber(usdtBalance?.marginBalance ?? totalMarginBalance),
        unrealizedProfit: parseRequiredNumber(usdtBalance?.unrealizedProfit ?? totalUnrealizedProfit),
        openPositions: positions.filter((position) => parseRequiredNumber(position.positionAmt) !== 0).length
    };
}

async function loadSymbolContext(client: BinanceFuturesClient, symbol: string): Promise<FuturesSymbolContext> {
    const exchangeInfo = await client.exchangeInfo();
    const normalized = normalizeFuturesSymbol(
        exchangeInfo.symbols.find((entry) => entry.symbol === symbol.toUpperCase()) ?? (() => {
            throw new Error(`Symbol not found in Binance futures exchange info: ${symbol}`);
        })()
    );

    if (normalized.status !== "TRADING") {
        throw new Error(`Symbol is not trading: ${symbol}`);
    }

    if (normalized.contractType !== "PERPETUAL") {
        throw new Error(`Symbol is not a perpetual futures contract: ${symbol}`);
    }

    return {
        symbol: normalized.symbol,
        stepSize: normalized.stepSize ?? 0.001,
        minQty: normalized.minQty,
        minNotional: normalized.minNotional,
        tickSize: normalized.tickSize
    };
}

async function loadMarkPrice(client: BinanceFuturesClient, symbol: string): Promise<number> {
    const premiumIndexRaw = await client.premiumIndex(symbol);
    const premiumIndex = Array.isArray(premiumIndexRaw) ? premiumIndexRaw[0] : premiumIndexRaw;
    return parseRequiredNumber(premiumIndex.markPrice);
}

function calculateExecutableQuantity(
    marginUsd: number,
    leverage: number,
    markPrice: number,
    context: FuturesSymbolContext
): number {
    if (marginUsd <= 0) throw new Error("marginUsd must be positive");
    if (leverage <= 0) throw new Error("leverage must be positive");
    if (markPrice <= 0) throw new Error("mark price must be positive");

    const rawQuantity = (marginUsd * leverage) / markPrice;
    const quantity = floorToStep(rawQuantity, context.stepSize);

    if (quantity <= 0) {
        throw new Error("calculated quantity is zero after exchange precision rounding");
    }

    if (context.minQty !== undefined && quantity < context.minQty) {
        throw new Error(`calculated quantity ${quantity} is below minimum quantity ${context.minQty}`);
    }

    const notional = quantity * markPrice;
    if (context.minNotional !== undefined && notional < context.minNotional) {
        throw new Error(`calculated notional ${notional} is below minimum notional ${context.minNotional}`);
    }

    return quantity;
}

function pickBalance(balances: FuturesAccountBalanceRecord[], asset: string): FuturesAccountBalanceRecord | undefined {
    return balances.find((balance) => balance.asset === asset) ?? balances[0];
}

async function ignoreNoop<T>(promise: Promise<T>): Promise<T | undefined> {
    try {
        return await promise;
    } catch (error) {
        const message = errorMessage(error);
        if (/no need to change/i.test(message) || /already/i.test(message)) {
            return undefined;
        }
        throw error;
    }
}

function normalizeMode(value: string | undefined): FuturesExecutionMode {
    const normalized = value?.trim().toLowerCase();
    if (normalized === "testnet") return "testnet";
    if (normalized === "live") return "live";
    return "disabled";
}

function floorToStep(value: number, step: number): number {
    if (step <= 0) return value;
    const precision = decimalsForStep(step);
    const factor = 10 ** precision;
    const stepUnits = Math.floor(step * factor);
    if (stepUnits <= 0) return value;
    const flooredUnits = Math.floor((value * factor) / stepUnits) * stepUnits;
    return Number((flooredUnits / factor).toFixed(precision));
}

function decimalsForStep(step: number): number {
    const asText = step.toString();
    if (asText.includes("e-")) {
        return Number(asText.split("e-")[1] ?? "0");
    }
    const decimalPart = asText.split(".")[1];
    return decimalPart ? decimalPart.length : 0;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function recordExecutionAudit(
    repository: FuturesMonitorRepository,
    input: Omit<FuturesExecutionAuditRecord, "id" | "createdAt">
): Promise<void> {
    try {
        await repository.recordExecutionAudit(input);
    } catch {
        // Audit logging must never block execution flow.
    }
}

async function recordBlockedExecution(
    repository: FuturesMonitorRepository,
    input: Omit<FuturesExecutionAuditRecord, "id" | "createdAt">
): Promise<never> {
    await recordExecutionAudit(repository, input);
    throw new ExecutionBlockedError(input.message);
}

async function ensureLiveTestnetPrerequisite(
    repository: FuturesMonitorRepository,
    positionId: string
): Promise<string | undefined> {
    const logs = await repository.listExecutionAuditLogs({
        positionId,
        outcome: "SUCCEEDED"
    });
    if (logs.some((log) => log.mode === "testnet")) {
        return undefined;
    }

    return `Live execution requires a successful testnet execution for position ${positionId} before production keys are used`;
}

async function calculateLiveDailyLoss(
    repository: FuturesMonitorRepository,
    currentWalletBalance: number,
    now = new Date()
): Promise<{
    dailyLossUsd: number;
    baselineWalletBalance: number;
}> {
    const dayKey = now.toISOString().slice(0, 10);
    const logs = await repository.listExecutionAuditLogs({
        outcome: "SUCCEEDED"
    });

    const liveWalletBalances = logs
        .filter((log) => log.mode === "live" && log.createdAt.slice(0, 10) === dayKey)
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
        .map((log) => extractWalletBalance(log.result))
        .filter((value): value is number => value !== undefined);

    if (liveWalletBalances.length === 0) {
        return {
            dailyLossUsd: 0,
            baselineWalletBalance: currentWalletBalance
        };
    }

    const baselineWalletBalance = liveWalletBalances[0] ?? 0;
    return {
        dailyLossUsd: Math.max(0, baselineWalletBalance - currentWalletBalance),
        baselineWalletBalance
    };
}

function extractWalletBalance(result: Record<string, unknown> | undefined): number | undefined {
    if (!result) return undefined;
    const account = result.account;
    if (!account || typeof account !== "object") return undefined;
    const walletBalance = (account as Record<string, unknown>).walletBalance;
    return typeof walletBalance === "number" && Number.isFinite(walletBalance) ? walletBalance : undefined;
}

function summarizeExecutionRequest(options: FuturesExecutionRequest): Record<string, unknown> {
    return {
        positionId: options.positionId,
        marginUsd: options.marginUsd,
        leverage: options.leverage,
        placeProtectionOrders: options.placeProtectionOrders,
        stopPrice: options.stopPrice,
        takeProfitPrice: options.takeProfitPrice
    };
}

function summarizeExecutionResult(result: FuturesExecutionResult): Record<string, unknown> {
    return {
        status: result.status,
        mode: result.mode,
        symbol: result.symbol,
        positionId: result.positionId,
        analysisId: result.analysisId,
        leverage: result.leverage,
        marginUsd: result.marginUsd,
        quantity: result.quantity,
        markPrice: result.markPrice,
        requestedStopPrice: result.requestedStopPrice,
        requestedTakeProfitPrice: result.requestedTakeProfitPrice,
        account: summarizeAccountSnapshot(result.account),
        orderKinds: result.orders.map((order) => order.kind),
        warningCount: result.warnings.length
    };
}

function summarizeAccountSnapshot(account: FuturesExecutionAccountSnapshot): Record<string, unknown> {
    return {
        availableBalance: account.availableBalance,
        walletBalance: account.walletBalance,
        marginBalance: account.marginBalance,
        unrealizedProfit: account.unrealizedProfit,
        openPositions: account.openPositions
    };
}

function parseOptionalPositiveNumber(value: string | undefined): number | undefined {
    if (value === undefined) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}
