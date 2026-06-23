# Binance MCP Server

Binance MCP Server exposes Binance spot and futures utilities over the Model Context Protocol (MCP). The repository is centered on a futures workflow:

- scan altcoins
- analyze a symbol
- publish a paper trade
- monitor and exit paper positions
- optionally execute testnet or live futures positions behind explicit safety gates
- review performance, alerts, and audit logs

It also includes the broader Binance tool families already present in the codebase, such as spot, wallet, convert, staking, mining, NFT, pay, rebate, dual investment, copy trading, C2C, fiat, and VIP loan tools.

## What This Project Does

- Runs as an MCP server over stdio for Claude Desktop or any other MCP host
- Persists paper-trade state locally in a JSON store
- Provides read-only market scan and symbol analysis tools
- Provides paper-trade entry, monitoring, manual close, and performance reporting
- Provides separate testnet and live futures execution tools with explicit opt-in
- Sends alerts to Telegram, Discord, or a generic webhook when configured

## Quick Start

```sh
git clone <your-repo-url>
cd binance-mcp
npm install
npm run build
node build/index.js
```

The server speaks MCP over stdio, so `node build/index.js` is meant to be launched by Claude Desktop or another MCP host, not opened in a browser.

## Requirements

- Node.js 20 or newer recommended
- npm
- A Binance API key and secret
- Claude Desktop or another MCP host if you want to use the server interactively
- Optional: Telegram, Discord, or webhook credentials for alerts

## Configuration

The server reads configuration from environment variables. You can set them in a local `.env` file for development or directly in your MCP host configuration.

### Required

| Variable | Purpose |
| --- | --- |
| `BINANCE_API_KEY` | Binance API key used for signed futures and account calls |
| `BINANCE_API_SECRET` | Binance API secret used for signed futures and account calls |

### Recommended for paper trading

| Variable | Purpose | Default |
| --- | --- | --- |
| `FUTURES_MONITOR_DB_PATH` | Path to the local paper-trading store | `./futures-monitor.json` in the package root |
| `FUTURES_ALERTS_ENABLED` | Enable or disable alert delivery | `true` unless set to `false` |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token for alerts | not set |
| `TELEGRAM_CHAT_ID` | Telegram chat ID for alerts | not set |
| `DISCORD_WEBHOOK_URL` | Discord webhook destination | not set |
| `FUTURES_ALERT_WEBHOOK_URL` | Generic webhook destination | not set |

### Futures execution

| Variable | Purpose | Notes |
| --- | --- | --- |
| `BINANCE_FUTURES_EXECUTION_MODE` | `disabled`, `testnet`, or `live` | Required for testnet/live execution tools |
| `BINANCE_FUTURES_TESTNET_BASE_URL` | Testnet REST base URL | Defaults to Binance futures testnet |
| `BINANCE_FUTURES_LIVE_BASE_URL` | Live REST base URL | Defaults to Binance futures live REST endpoint |
| `BINANCE_FUTURES_BASE_URL` | Shared REST base URL override | Used when execution-specific base URL is not set |
| `BINANCE_FUTURES_EXECUTION_BASE_URL` | Execution-only REST base URL override | Highest priority for execution client |
| `BINANCE_FUTURES_RECV_WINDOW` | Signed request receive window | Optional |
| `BINANCE_FUTURES_ENABLE_LIVE_EXECUTION` | Explicit opt-in for live execution | Must be `true` for live execution |
| `BINANCE_FUTURES_LIVE_KILL_SWITCH` | Hard stop for live execution | Must not be `true` |
| `BINANCE_FUTURES_LIVE_MAX_DAILY_LOSS_USD` | Optional live risk cap | Parsed when live execution is enabled |
| `BINANCE_FUTURES_WS_BASE_URL` | WebSocket base URL for futures streams | Optional |
| `BINANCE_FUTURES_STALE_OPEN_ORDER_MAX_AGE_MS` | Default stale-order cleanup threshold | Optional |

## Claude Desktop Setup

Add the server to your Claude Desktop configuration file:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- Linux: `~/.config/Claude/claude_desktop_config.json`

Example entry:

```json
{
  "mcpServers": {
    "binance-mcp": {
      "command": "node",
      "args": [
        "/absolute/path/to/binance-mcp/build/index.js"
      ],
      "env": {
        "BINANCE_API_KEY": "your_binance_api_key_here",
        "BINANCE_API_SECRET": "your_binance_api_secret_here",
        "FUTURES_ALERTS_ENABLED": "true",
        "TELEGRAM_BOT_TOKEN": "your_telegram_bot_token",
        "TELEGRAM_CHAT_ID": "your_telegram_chat_id"
      },
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

After editing the file:

1. Run `npm run build` in the repo.
2. Restart Claude Desktop.
3. Open a new chat and use the Binance MCP tools.

## Running Standalone

The MCP server itself is started with:

```sh
npm run build
node build/index.js
```

This is useful for local MCP host integrations or when you want to confirm the server starts cleanly.

## Futures Workflow

The futures workflow is designed to keep trade entry, trade management, and execution separate.

For the examples in this guide, the two demo altcoins are:

- `SOLUSDT` for the main path
- `XRPUSDT` for the alternate path

| Symbol | Role in this guide |
| --- | --- |
| `SOLUSDT` | Main walk-through for scan, analysis, paper entry, monitoring, and performance review |
| `XRPUSDT` | Alternate walk-through for comparison, manual close, and side-by-side review |

They are both liquid USD-M perpetual contracts that make it easy to demonstrate the full workflow, but you should always confirm the latest scan before publishing any trade.

### 1. Scan the market

Use `binanceFuturesScanAltcoins` to generate a ranked list of liquid USD-M perpetual altcoin candidates.

What it does:

- scans Binance futures metadata and market data
- filters out illiquid or invalid contracts
- ranks candidates by liquidity and market quality
- returns read-only output
- does not open a position

Recommended use:

```json
{
  "quoteAssets": ["USDT"],
  "excludeBaseAssets": ["BTC", "ETH", "BNB", "USDC", "FDUSD", "TUSD", "DAI", "USDP", "EUR", "TRY", "BRL"],
  "minQuoteVolume24h": 25000000,
  "minTrades24h": 25000,
  "maxSymbolsToAnalyze": 10
}
```

Use the scan output as a shortlist, not as a trade signal by itself.

### 2. Analyze one symbol

Use `binanceFuturesAnalyzeSymbol` to get a full long/short analysis for a specific symbol.

What it returns:

- indicator snapshots
- derivatives snapshot
- long setup analysis
- short setup analysis
- score and risk label
- entry plan

Example:

```json
{
  "symbol": "SOLUSDT",
  "interval": "15m",
  "trendInterval": "1h",
  "candleLimit": 200,
  "persist": true
}
```

Use `persist: false` if you only want the analysis result and do not want to write it to the local store.

Repeat the same call for `XRPUSDT` when you want to compare a second altcoin against the same rules.

### 3. Publish a paper trade

Use `binanceFuturesPublishEntrySignal` to create a local paper position.

This is the paper-trade entry point.

What it does:

- analyzes the symbol
- saves the analysis
- publishes a paper entry signal
- creates an open paper position
- writes an `OPENED` event
- optionally sends alerts
- does not place a real Binance order

Important rules:

- `minScore` is a hard threshold
- `allowWatchOnly` only bypasses rejection reasons, not the score threshold
- if the score is below `minScore`, the signal is rejected and no position is opened

Example:

```json
{
  "symbol": "XRPUSDT",
  "side": "LONG",
  "minScore": 60,
  "allowWatchOnly": false,
  "sendAlerts": true
}
```

This example uses `XRPUSDT` so you can see a second symbol in the workflow. Swap it to `SOLUSDT` if that is the stronger signal on the day.

### 4. Monitor open paper positions

Use `binanceFuturesMonitorOpenPositions` or the CLI runner `npm run futures:monitor -- [options]`.

What the monitor does:

- refreshes futures market data
- evaluates exit rules
- writes monitor events
- optionally sends alerts
- closes paper positions when configured rules trigger

Default close behavior:

| Event | Default close? |
| --- | --- |
| `STOP_HIT` | yes |
| `TARGET_HIT` | yes |
| `TIME_EXIT` | yes |
| `STALE_DATA` | no |
| `SPREAD_WIDENED` | no |
| `VOLUME_DECAY` | no |
| `OPEN_INTEREST_DIVERGENCE` | no |

The CLI runner intentionally exposes a stricter surface than the MCP tool. It keeps the normal defaults and lets you override the common stop/target controls, while the MCP tool itself exposes the full configuration.

Example monitor command:

```sh
npm run futures:monitor -- --interval-ms 60000 --max-runs 1 --no-alerts
```

### 5. Manually close a paper position

Use `binanceFuturesCloseSignal` when you want to close a paper trade by hand.

Example:

```json
{
  "positionId": "position_123",
  "reason": "manual exit after trend loss",
  "sendAlerts": true
}
```

This writes a `CLOSED` event, calculates PnL, and can send a close alert.

### 6. Inspect open paper positions

Use `binanceFuturesGetOpenPositionStatus` to list open positions, optionally with their event history.

Use `binanceFuturesRiskSummary` when you want a compact risk snapshot of the current paper portfolio.

Example:

```json
{
  "symbol": "SOLUSDT",
  "includeEvents": true
}
```

If you have both demo positions open, run the same call for `XRPUSDT` so you can compare the two trade tracks side by side.

### 7. Review performance

Use `binanceFuturesPaperPerformance` to summarize the persisted paper-trade history.

Supported formats:

- `json`
- `markdown`
- `csv`

Example:

```json
{
  "symbol": "SOLUSDT",
  "format": "markdown"
}
```

One-off CLI report:

```sh
npm run futures:performance -- --symbol SOLUSDT --window-hours 24 --format markdown
```

### 8. Send and inspect alerts

Use `binanceFuturesSendTestAlert` to confirm alert delivery.

Use `binanceFuturesGetAlertDeliveries` to inspect the persisted alert-delivery log.

Alert destinations supported by the code:

- Telegram
- Discord webhook
- generic webhook

If `FUTURES_ALERTS_ENABLED=false`, alert delivery is skipped.

### 9. Testnet execution

Use `binanceFuturesExecuteTestnetSignal` to execute a persisted paper position on Binance USD-M testnet.

What it does:

- requires `BINANCE_FUTURES_EXECUTION_MODE=testnet`
- uses isolated margin
- sets leverage
- places a market entry
- places protective stop and take-profit orders by default

Example:

```json
{
  "positionId": "position_123",
  "marginUsd": 50,
  "leverage": 3,
  "placeProtectionOrders": true
}
```

### 10. Live execution

Use `binanceFuturesExecuteLiveSignal` only when you explicitly want to enable live trading.

Live execution requires:

- `BINANCE_FUTURES_EXECUTION_MODE=live`
- `BINANCE_FUTURES_ENABLE_LIVE_EXECUTION=true`
- `BINANCE_FUTURES_LIVE_KILL_SWITCH` not set to `true`
- Binance API credentials with the correct permissions
- a previously successful testnet execution for the same paper position

The live flow also keeps the same protective rules as testnet execution and records audit logs.

### 11. Check execution status and audit trail

Use `binanceFuturesExecutionStatus` to inspect the configured execution mode, credential readiness, and a balance snapshot before you place any testnet or live trade.

Use `binanceFuturesExecutionAuditLog` to review blocked, started, failed, and successful execution attempts, plus order-reconciliation events.

### 12. Clean up stale open orders

Use `binanceFuturesCleanupStaleOpenOrders` when you want to reconcile open futures orders.

What it does:

- lists open orders
- checks current position risk
- cancels stale orders older than the configured threshold
- cancels orphaned stop/take-profit orders after the position is already closed
- records an execution audit trail

Example:

```json
{
  "symbol": "SOLUSDT",
  "maxOrderAgeMs": 86400000,
  "cancelOrphanedProtectionOrders": true
}
```

## Command-Line Tools

These npm scripts are available after `npm run build`:

| Script | Purpose |
| --- | --- |
| `npm run futures:monitor` | Run the paper monitor loop |
| `npm run futures:cleanup` | Reconcile stale open orders |
| `npm run futures:report` | Run the scheduled performance-report loop |
| `npm run futures:performance` | Print a one-off paper performance report |
| `npm run futures:ops` | Start monitor, cleanup, and report together under PM2 |
| `npm run futures:ops:status` | Show the PM2-backed status summary |

## Process Manager Mode

The project includes `ecosystem.config.cjs` for running the futures workers side by side under PM2:

- `futures-monitor`
- `futures-cleanup`
- `futures-report`

Defaults used by the config:

- monitor every 60 seconds
- cleanup every 5 minutes
- performance report every 24 hours

Start them with:

```sh
npm run build
npm run futures:ops
```

Check status with:

```sh
npm run futures:ops:status
```

The wrapper stores PM2 state in the local `.pm2/` directory.

## Persistence and Files

The paper-trading and audit state is stored locally in `futures-monitor.json` by default.

If you need to place the file somewhere else, set:

```sh
FUTURES_MONITOR_DB_PATH=/absolute/path/to/writable/futures-monitor.json
```

This is useful if the default project root is not writable in your environment.

Other local state:

- `.pm2/` for process-manager metadata
- alert delivery history in the same JSON store
- execution audit logs in the same JSON store

## Recommended Trade Lifecycle

If you want a disciplined workflow, use this sequence:

1. Run `binanceFuturesScanAltcoins` to get a liquid shortlist.
2. Run `binanceFuturesAnalyzeSymbol` on the strongest candidates.
3. Publish a paper trade with `binanceFuturesPublishEntrySignal`.
4. Let the monitor run and manage exits automatically.
5. Review `binanceFuturesPaperPerformance`.
6. If you want to move beyond paper, try `binanceFuturesExecuteTestnetSignal`.
7. Only use live execution when you have explicitly enabled it and you understand the risk gates.

## Troubleshooting

### The signal was rejected

- Increase the score by choosing a stronger symbol or timeframe
- Lower `minScore` if you are intentionally testing a weak setup
- Remember that `allowWatchOnly` does not bypass `minScore`

### No alert was sent

- Check `FUTURES_ALERTS_ENABLED`
- Make sure at least one destination is configured
- For Telegram, verify that the bot token and chat ID are both present

### The store cannot be written

- Ensure `futures-monitor.json` is in a writable directory
- Set `FUTURES_MONITOR_DB_PATH` to a writable path if needed

### Execution is blocked

- Confirm `BINANCE_FUTURES_EXECUTION_MODE=testnet` or `live`
- For live execution, confirm `BINANCE_FUTURES_ENABLE_LIVE_EXECUTION=true`
- Make sure the kill switch is not enabled
- Verify the Binance API key and secret are present

### The scan returns no candidates

- Relax the filters
- Lower the volume and open-interest thresholds
- Expand the symbol universe if needed

## Safety Notes

- Paper trading is local simulation only
- Testnet execution is still separate from live trading
- Live trading remains disabled until explicitly enabled in the environment
- The project records alerts, audit logs, and performance data locally so you can review behavior before risking capital

## Other Binance Tools

The repository also exposes the broader Binance tool families already present in the codebase, including:

- spot trading and market data
- wallet/account management
- convert
- staking
- mining
- NFT
- pay
- rebate
- dual investment
- copy trading
- C2C
- fiat
- VIP loan
- algorithmic trading helpers

If you want those documented in the same level of detail as the futures workflow, I can expand this README further.
