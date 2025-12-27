// src/utils/errorHandler.ts
/**
 * Comprehensive error handling utilities for Binance MCP
 * Provides detailed error messages and categorization
 */

export enum ErrorCategory {
    AUTHENTICATION = "AUTHENTICATION",
    NETWORK = "NETWORK",
    RATE_LIMIT = "RATE_LIMIT",
    INVALID_PARAMETER = "INVALID_PARAMETER",
    INSUFFICIENT_BALANCE = "INSUFFICIENT_BALANCE",
    ORDER_FAILED = "ORDER_FAILED",
    PERMISSION_DENIED = "PERMISSION_DENIED",
    MARKET_CLOSED = "MARKET_CLOSED",
    UNKNOWN = "UNKNOWN"
}

export interface BinanceError {
    category: ErrorCategory;
    code?: string | number;
    message: string;
    originalError: string;
    helpText: string;
    timestamp: number;
    retryable: boolean;
}

/**
 * Parse and categorize Binance API errors
 */
export function parseBinanceError(error: any): BinanceError {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorString = errorMessage.toLowerCase();
    const timestamp = Date.now();

    // Authentication errors
    if (errorString.includes("401") || 
        errorString.includes("authentication") || 
        errorString.includes("invalid api-key") ||
        errorString.includes("signature")) {
        return {
            category: ErrorCategory.AUTHENTICATION,
            code: "401",
            message: "Authentication failed",
            originalError: errorMessage,
            helpText: "Your API key or secret is incorrect or invalid. Please verify your BINANCE_API_KEY and BINANCE_API_SECRET environment variables. Ensure the API key has not been deleted or expired.",
            timestamp,
            retryable: false
        };
    }

    // Permission errors
    if (errorString.includes("403") || 
        errorString.includes("forbidden") || 
        errorString.includes("not authorized") ||
        errorString.includes("permission denied")) {
        return {
            category: ErrorCategory.PERMISSION_DENIED,
            code: "403",
            message: "Permission denied",
            originalError: errorMessage,
            helpText: "Your API key doesn't have the required permissions for this operation. Please check your API key settings on Binance and ensure the necessary permissions are enabled (e.g., Spot Trading, Futures Trading, etc.).",
            timestamp,
            retryable: false
        };
    }

    // Rate limit errors
    if (errorString.includes("429") || 
        errorString.includes("rate limit") || 
        errorString.includes("too many requests")) {
        return {
            category: ErrorCategory.RATE_LIMIT,
            code: "429",
            message: "Rate limit exceeded",
            originalError: errorMessage,
            helpText: "You have exceeded the API rate limit. Binance enforces rate limits to prevent abuse. Please wait a few seconds and try again. Consider implementing exponential backoff for retry logic.",
            timestamp,
            retryable: true
        };
    }

    // Network errors
    if (errorString.includes("network") || 
        errorString.includes("enotfound") || 
        errorString.includes("timeout") ||
        errorString.includes("econnrefused") ||
        errorString.includes("econnreset")) {
        return {
            category: ErrorCategory.NETWORK,
            code: "NETWORK_ERROR",
            message: "Network connectivity issue",
            originalError: errorMessage,
            helpText: "Unable to connect to Binance API. Possible causes: 1) No internet connection, 2) Binance is blocked in your region (consider using a VPN), 3) Firewall blocking connection, 4) Binance service is temporarily down. Check https://www.binance.com/en/my/dashboard for service status.",
            timestamp,
            retryable: true
        };
    }

    // Invalid parameter errors
    if (errorString.includes("invalid") || 
        errorString.includes("illegal parameter") ||
        errorString.includes("missing parameter") ||
        errorString.includes("bad request")) {
        return {
            category: ErrorCategory.INVALID_PARAMETER,
            code: "INVALID_PARAM",
            message: "Invalid parameter",
            originalError: errorMessage,
            helpText: "One or more parameters provided are invalid. Please check the parameter requirements for this operation. Common issues: incorrect symbol format (should be like 'BTCUSDT'), invalid quantity precision, or missing required parameters.",
            timestamp,
            retryable: false
        };
    }

    // Insufficient balance errors
    if (errorString.includes("insufficient balance") || 
        errorString.includes("account has insufficient balance") ||
        errorString.includes("balance is not enough")) {
        return {
            category: ErrorCategory.INSUFFICIENT_BALANCE,
            code: "INSUFFICIENT_BALANCE",
            message: "Insufficient balance",
            originalError: errorMessage,
            helpText: "Your account does not have sufficient funds to complete this operation. Please check your available balance and ensure you have enough funds (including fees) before placing orders.",
            timestamp,
            retryable: false
        };
    }

    // Order errors
    if (errorString.includes("order") && 
        (errorString.includes("failed") || 
         errorString.includes("rejected") ||
         errorString.includes("would immediately match"))) {
        return {
            category: ErrorCategory.ORDER_FAILED,
            code: "ORDER_FAILED",
            message: "Order execution failed",
            originalError: errorMessage,
            helpText: "The order could not be executed. Common reasons: 1) Price moved too quickly (for limit orders), 2) Order size too small/large, 3) Market is closed or suspended, 4) Post-only order would immediately match. Check order parameters and market status.",
            timestamp,
            retryable: false
        };
    }

    // Market closed
    if (errorString.includes("market is closed") || 
        errorString.includes("trading is not available")) {
        return {
            category: ErrorCategory.MARKET_CLOSED,
            code: "MARKET_CLOSED",
            message: "Market is closed",
            originalError: errorMessage,
            helpText: "The market for this trading pair is currently closed or suspended. This may be due to maintenance, delisting, or regulatory reasons. Check Binance announcements for more information.",
            timestamp,
            retryable: false
        };
    }

    // Unknown error
    return {
        category: ErrorCategory.UNKNOWN,
        code: "UNKNOWN",
        message: "Unknown error",
        originalError: errorMessage,
        helpText: "An unexpected error occurred. Please check the error message for details. If the issue persists, consult Binance API documentation or contact support.",
        timestamp,
        retryable: false
    };
}

/**
 * Format error for user-friendly display
 */
export function formatError(error: BinanceError): string {
    const emoji = error.retryable ? "⚠️" : "❌";
    const retryText = error.retryable ? " (Retryable)" : "";
    
    return `${emoji} ${error.category} Error${retryText}

📋 Message: ${error.message}
🔍 Details: ${error.originalError}
💡 Help: ${error.helpText}
🕐 Time: ${new Date(error.timestamp).toISOString()}
${error.code ? `📌 Code: ${error.code}` : ''}`;
}

/**
 * Handle error and return formatted response
 */
export function handleBinanceError(error: any): { content: Array<{ type: "text"; text: string }>; isError: true } {
    const parsedError = parseBinanceError(error);
    const formattedError = formatError(parsedError);
    
    return {
        content: [
            { type: "text" as const, text: formattedError }
        ],
        isError: true
    };
}

/**
 * Log structured error for monitoring and debugging
 */
export function logStructuredError(error: BinanceError, context?: Record<string, any>): void {
    const logEntry = {
        timestamp: new Date(error.timestamp).toISOString(),
        category: error.category,
        code: error.code,
        message: error.message,
        retryable: error.retryable,
        context: context || {},
        originalError: error.originalError
    };
    
    console.error("[BinanceMCP Error]", JSON.stringify(logEntry, null, 2));
}
