import { FuturesTradeSide } from "./futuresAnalysis.js";

export type FuturesExecutionMode = "disabled" | "testnet" | "live";

export type FuturesExecutionAuditAction = "EXECUTION" | "ORDER_RECONCILIATION";

export type FuturesExecutionAuditOutcome = "STARTED" | "SUCCEEDED" | "FAILED" | "BLOCKED";

export type FuturesExecutionPolicy = {
    mode: FuturesExecutionMode;
    allowed: boolean;
    baseUrl: string;
    liveExecutionEnabled: boolean;
    liveKillSwitch: boolean;
    hasCredentials: boolean;
    maxDailyLossUsd?: number;
    reason?: string;
};

export type FuturesExecutionAccountSnapshot = {
    availableBalance: number;
    walletBalance: number;
    marginBalance: number;
    unrealizedProfit: number;
    openPositions: number;
};

export type FuturesExecutionStatus = {
    checkedAt: string;
    policy: FuturesExecutionPolicy;
    account?: FuturesExecutionAccountSnapshot;
    warnings: string[];
};

export type FuturesExecutionRequest = {
    positionId: string;
    marginUsd: number;
    leverage?: number;
    placeProtectionOrders?: boolean;
    stopPrice?: number;
    takeProfitPrice?: number;
    recvWindow?: number;
};

export type FuturesExecutionOrderSide = "BUY" | "SELL";

export type FuturesExecutionOrderType = "MARKET" | "STOP_MARKET" | "TAKE_PROFIT_MARKET";

export type FuturesExecutionMarginType = "ISOLATED" | "CROSSED";

export type FuturesExecutionOrderRecord = {
    kind: "ENTRY" | "STOP" | "TAKE_PROFIT";
    order: Record<string, unknown>;
};

export type FuturesExecutionResult = {
    status: "executed";
    mode: "testnet" | "live";
    checkedAt: string;
    symbol: string;
    side: FuturesTradeSide;
    positionId: string;
    analysisId: string;
    leverage: number;
    marginUsd: number;
    quantity: number;
    markPrice: number;
    requestedStopPrice: number;
    requestedTakeProfitPrice: number;
    account: FuturesExecutionAccountSnapshot;
    policy: FuturesExecutionPolicy;
    warnings: string[];
    orders: FuturesExecutionOrderRecord[];
};

export type FuturesExecutionAuditRecord = {
    id: string;
    action: FuturesExecutionAuditAction;
    outcome: FuturesExecutionAuditOutcome;
    mode: FuturesExecutionMode;
    symbol?: string;
    positionId?: string;
    analysisId?: string;
    message: string;
    request?: Record<string, unknown>;
    result?: Record<string, unknown>;
    error?: string;
    createdAt: string;
};

export type FuturesAccountBalanceRecord = {
    asset: string;
    balance?: string;
    crossWalletBalance?: string;
    availableBalance?: string;
    marginBalance?: string;
    unrealizedProfit?: string;
    maxWithdrawAmount?: string;
};

export type FuturesAccountInfoResponse = {
    totalWalletBalance?: string;
    totalMarginBalance?: string;
    totalUnrealizedProfit?: string;
    availableBalance?: string;
    positions?: Array<{
        symbol: string;
        positionSide: string;
        positionAmt: string;
        updateTime?: number;
    }>;
};

export type FuturesPositionRiskRecord = {
    symbol: string;
    positionSide: string;
    positionAmt: string;
    entryPrice?: string;
    markPrice?: string;
    liquidationPrice?: string;
    notional?: string;
    leverage?: string;
    marginType?: string;
    updateTime?: number;
};

export type FuturesSignedOrderResponse = {
    symbol?: string;
    orderId?: number;
    clientOrderId?: string;
    status?: string;
    side?: string;
    type?: string;
    reduceOnly?: boolean;
    closePosition?: boolean;
    positionSide?: string;
    origQty?: string;
    executedQty?: string;
    avgPrice?: string;
    price?: string;
    stopPrice?: string;
    updateTime?: number;
};

export type FuturesOpenOrderRecord = {
    symbol: string;
    orderId: number;
    clientOrderId?: string;
    price?: string;
    origQty?: string;
    executedQty?: string;
    status?: string;
    side?: FuturesExecutionOrderSide;
    type?: string;
    reduceOnly?: boolean;
    closePosition?: boolean;
    positionSide?: string;
    stopPrice?: string;
    time?: number;
    updateTime?: number;
    workingType?: string;
    priceProtect?: boolean;
};

export type FuturesOpenOrderCleanupEntry = {
    order: FuturesOpenOrderRecord;
    reason: string;
    stale: boolean;
    orphaned: boolean;
    canceled: boolean;
    cancelResponse?: Record<string, unknown>;
    error?: string;
};

export type FuturesOpenOrderCleanupResult = {
    status: "reconciled";
    mode: "testnet" | "live";
    checkedAt: string;
    symbol?: string;
    maxOrderAgeMs: number;
    totalOpenOrders: number;
    staleOrders: number;
    orphanedOrders: number;
    canceledOrders: number;
    skippedOrders: number;
    failedOrders: number;
    warnings: string[];
    policy: FuturesExecutionPolicy;
    orders: FuturesOpenOrderCleanupEntry[];
};
