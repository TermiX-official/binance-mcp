# Binance MCP Server

## Overview

Binance MCP Server is a backend service designed to interact with the Binance API. It facilitates seamless interaction with the Binance exchange, enabling users to view their portfolio, convert tokens, and execute trades with minimal market impact. The server utilizes the Model Context Protocol (MCP) framework to ensure secure, structured, and efficient transactions.

⚠️ **IMPORTANT**: This server handles sensitive financial data. Please read [SECURITY.md](SECURITY.md) before use.

### Key Functionalities:

- Interact with Binance exchange API for account information and trading
- Display portfolio composition and valuation
- Execute smart token conversions with market impact mitigation
- Process market orders and algorithmic trading strategies
- Retrieve real-time trading data and account information
- Implement structured transactions using the Model Context Protocol framework
- Provide secure authentication and API key management for Binance integration

## Features

- [x] **Binance API Integration**: Connect to Binance exchange for account information and trading operations
- [x] **Portfolio Management**: View detailed portfolio composition, market value, and percentage allocation
- [x] **Portfolio Analytics**: Historical account snapshots to monitor performance over time (via BinanceAccountSnapshot)
- [x] **Smart Token Conversion**: Convert between tokens with intelligent order execution strategies
- [x] **Market Impact Mitigation**: Automatically use algorithmic trading for larger orders to prevent price slippage
- [x] **Account Management**: Retrieve detailed account information, balances, and trading history
- [x] **Market Data Access**: Access real-time order books and market data for informed trading decisions
- [x] **Order Execution**: Place spot market orders with flexible quantity specifications
- [x] **Algorithmic Trading Support**: Implement Time-Weighted Average Price (TWAP) orders to minimize market impact
- [x] **Automated Trading**: Execute trades programmatically based on predefined strategies (DCA, Conditional Orders, Scheduled Trades)
- [x] **Secure Authentication**: Validate API keys, test connections, and check permissions securely
- [x] **Comprehensive Error Handling**: Detailed error categorization, helpful messages, and structured logging

## Requirements

Before setting up the Binance MCP Server, ensure you have the following installed:

- Node.js (v16 or later)
- npm or yarn
- Binance API key and secret (for Binance exchange integration)
- A valid Binance Smart Chain (BSC) wallet private key (for blockchain transactions)

## Installation

Clone the repository and install dependencies:

```sh
git clone https://github.com/your-repo/binance-mcp-server.git
cd binance-mcp-server
npm install  # or yarn install
```

## Configuration

To configure the server, create a `.env` file in the root directory and specify the following variables:

```sh
# Binance API Configuration
BINANCE_API_KEY=your_binance_api_key_here
BINANCE_API_SECRET=your_binance_api_secret_here
```

## Creating a Binance API Key

Before using the Binance API integration, you need to create an API key. This allows you to connect to Binance's servers via several programming languages, pull data from Binance, and interact with external applications. You can view your wallet and transaction data, make trades, and deposit and withdraw funds in third-party programs.

**Prerequisites:**
- You need to make a deposit of any amount to your Spot Wallet to activate your account
- Complete identity verification
- Enable two-factor authentication (2FA) on your account

**Steps to create a Binance API Key:**

1. Log in to your Binance account and click the profile icon, then [Account].
   ![Binance Homepage](readme/homepage.png)

2. Go to [API Management] then click [Create API].
   ![API Management](readme/API%20Management.png)

3. Select your preferred API Key type:
   - System-generated API keys (HMAC symmetric encryption) - You'll get the API key and the Secret Key.
   - Self-generated API keys (Ed25519 or RSA asymmetric encryption) - You'll receive an API key, but you have to create your own public-private key pair.
   ![API Key Type](readme/API%20Key%20Type.png)

4. Enter a label/name for your API Key.
   ![Create API key](readme/Create%20API%20key.png)

5. Verify with your 2FA devices and passkeys.
   ![Security Management](readme/Security%20Management.png)

6. Your API key is now created.

For more details on Binance API, please refer to the [Binance API Documentation](https://developers.binance.com/en/).


## Integration with Claude Desktop

Before integrating this MCP server with Claude Desktop, ensure you have the following installed:

- Claude Desktop

Then build the server using the following command:

```sh
npm run build  
```

To add this MCP server to Claude Desktop:

Create or edit the Claude Desktop configuration file at:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- Linux: `~/.config/Claude/claude_desktop_config.json`

Add the following configuration:

```json
{
    "mcpServers": {
        "binance-mcp": {
            "command": "node",
            "args": [
                "/Users/Username/Desktop/binance-mcp/build/index.js"
            ],
            "env": {
                "BINANCE_API_KEY": "BINANCE_API_KEY",
                "BINANCE_API_SECRET": "BINANCE_API_SECRET"
            },
            "disabled": false,
            "autoApprove": []
        }
    }
}
```

Make sure to pass the correct location of the `index.js` file in the `args` field.

Restart Claude Desktop for the changes to take effect.

## Usage (For Connecting MCP HOST other than Claude)

### Start the Server

To start the MCP server, run:

```sh
npm start  # or node index.js
```

## Functions

### Core Binance API Functions

1. **Get Binance Account Information - `BinanceGetAccount`**

   Retrieves comprehensive information about your Binance account, including balances, trading permissions, and account status.

2. **Get Binance Account Snapshot - `BinanceAccountSnapshot`**
    ```json
    {
        "type": "SPOT",
        "limit": 7
    }
    ```
    Gets snapshots of your Binance account status (Spot/Margin/Futures) for the last 30 days, including BTC valuation and current BTC price.

3. **Check Binance Order Book - `BinanceOrderBook`**
    ```json
    {
        "symbol": "BTCUSDT"
    }
    ```
    Retrieves the current order book for a specified trading pair, showing available buy and sell orders up to 50 levels deep.

4. **Place Spot Market Order - `BinanceNewOrder`**
    ```json
    {
        "symbol": "BTCUSDT",
        "side": "BUY",
        "type": "MARKET",
        "quantity": 0.001
    }
    ```
    Places a market order for immediate execution at the best available price. Supports multiple order types (MARKET, LIMIT, STOP_LOSS, etc.). Suitable for small to medium orders.

5. **Place TWAP Order - `BinanceSpotTwapNewTrade`**
    ```json
    {
        "symbol": "BTCUSDT",
        "side": "BUY",
        "quantity": 1.0,
        "duration": 3600
    }
    ```
    Places a Time-Weighted Average Price (TWAP) order that executes gradually over a specified duration to minimize market impact. Suitable for large orders that might otherwise cause significant price movements.

### Automated Trading Strategies

6. **Scheduled Trade - `BinanceScheduledTrade`**
    ```json
    {
        "symbol": "BTCUSDT",
        "side": "BUY",
        "quantity": 0.5,
        "executeAt": 1735401600000,
        "strategy": "TWAP",
        "twapDuration": 1800
    }
    ```
    Schedule a trade to be executed at a specific time with optional TWAP strategy for gradual execution.

7. **Conditional Order - `BinanceConditionalOrder`**
    ```json
    {
        "symbol": "BTCUSDT",
        "side": "BUY",
        "triggerPrice": 95000,
        "triggerCondition": "BELOW",
        "quantity": 0.1,
        "orderType": "MARKET"
    }
    ```
    Place a conditional order that executes when a price condition is met (similar to stop-loss or take-profit).

8. **Dollar-Cost Averaging Strategy - `BinanceDCAStrategy`**
    ```json
    {
        "symbol": "BTCUSDT",
        "amountPerInterval": 100,
        "intervalHours": 24,
        "totalIntervals": 30
    }
    ```
    Set up a DCA strategy that buys a fixed amount at regular intervals to reduce volatility impact.

### Security & Authentication

9. **Validate API Key - `BinanceValidateApiKey`**

   Validate that your Binance API key is valid, authenticated, and working correctly.

10. **Test Connection - `BinanceTestConnection`**

    Test connectivity to Binance API and check server time synchronization without authentication.

11. **API Key Permissions - `BinanceApiKeyPermissions`**

    Get detailed information about your API key's permissions and restrictions to understand what operations are allowed.

## Model Context Protocol (MCP)

The **Model Context Protocol (MCP)** is an open standard designed to enhance the way applications interact with AI models and blockchain-based computational systems. MCP establishes structured context that improves the efficiency of automated transactions and decentralized applications.

### Benefits of MCP:

- **Standardization**: Defines a unified approach for application interactions.
- **Efficiency**: Reduces computational overhead and improves transaction speed.
- **Interoperability**: Supports integration across multiple platforms and blockchain ecosystems.

## Error Handling

The Binance MCP Server includes a comprehensive error handling system that categorizes errors, provides helpful messages, and suggests solutions. Errors are automatically parsed and categorized into the following types:

### Error Categories

- **AUTHENTICATION**: Invalid API key or secret, signature errors
  - *Solution*: Verify your BINANCE_API_KEY and BINANCE_API_SECRET environment variables

- **PERMISSION_DENIED**: API key lacks required permissions
  - *Solution*: Check your API key settings on Binance and enable necessary permissions

- **RATE_LIMIT**: Too many requests sent to Binance API
  - *Solution*: Wait a few seconds and try again. The error is retryable.

- **NETWORK**: Connectivity issues, timeouts, DNS resolution failures
  - *Solution*: Check internet connection, VPN if in restricted region, firewall settings

- **INVALID_PARAMETER**: Invalid or missing required parameters
  - *Solution*: Review parameter requirements, check symbol format, quantity precision

- **INSUFFICIENT_BALANCE**: Not enough funds to complete operation
  - *Solution*: Check available balance and ensure sufficient funds (including fees)

- **ORDER_FAILED**: Order rejected or could not be executed
  - *Solution*: Check order parameters, market status, price limits

- **MARKET_CLOSED**: Trading pair is closed, suspended, or under maintenance
  - *Solution*: Check Binance announcements for market status

### Error Response Format

All errors include:
- **Category**: Error type for easy identification
- **Message**: Brief description of what went wrong
- **Details**: Original error message from Binance
- **Help**: Actionable suggestions to resolve the issue
- **Retryable**: Whether the operation can be retried
- **Code**: Error code if available
- **Timestamp**: When the error occurred

### Structured Logging

Errors are logged in JSON format for easy monitoring and debugging:
```json
{
  "timestamp": "2025-12-26T10:30:00.000Z",
  "category": "INSUFFICIENT_BALANCE",
  "code": "INSUFFICIENT_BALANCE",
  "message": "Insufficient balance",
  "retryable": false,
  "context": {
    "symbol": "BTCUSDT",
    "side": "BUY",
    "quantity": 1.0
  }
}
```

Check the console logs for detailed debugging information.


## License

This project is open-source under the MIT License.

For contributions, bug reports, or feature requests, submit an issue on [GitHub](https://github.com/your-repo/binance-mcp-server).
