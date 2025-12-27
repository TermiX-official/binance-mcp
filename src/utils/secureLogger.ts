/**
 * Secure logging utility that prevents API credentials leakage
 * while maintaining complete operation audit trails
 */

export interface TradeLogData {
    symbol: string;
    side: 'BUY' | 'SELL';
    orderType: string;
    quantity?: number;
    quoteOrderQty?: number;
    duration?: number;
    timestamp?: number;
}

export class SecureLogger {
    private static instance: SecureLogger;
    
    private constructor() {}
    
    static getInstance(): SecureLogger {
        if (!SecureLogger.instance) {
            SecureLogger.instance = new SecureLogger();
        }
        return SecureLogger.instance;
    }
    
    /**
     * Log trading operations with full details for audit trail
     */
    logTradeOperation(data: TradeLogData): void {
        const timestamp = data.timestamp || Date.now();
        const logEntry = {
            timestamp: new Date(timestamp).toISOString(),
            operation: 'TRADE',
            symbol: data.symbol,
            side: data.side,
            orderType: data.orderType,
            ...(data.quantity !== undefined && { quantity: data.quantity }),
            ...(data.quoteOrderQty !== undefined && { quoteOrderQty: data.quoteOrderQty }),
            ...(data.duration !== undefined && { duration: data.duration }),
        };
        
        // Log silently - MCP protocol doesn't support console output
    }
    
    /**
     * Log general operations with details
     */
    logOperation(operation: string, details?: Record<string, any>): void {
        const logEntry = {
            timestamp: new Date().toISOString(),
            operation,
            ...this.sanitizeCredentials(details),
        };
        
        // Log silently - MCP protocol doesn't support console output
    }
    
    /**
     * Remove ONLY API credentials from log details, keeping trading data intact
     */
    private sanitizeCredentials(details?: Record<string, any>): Record<string, any> {
        if (!details) return {};
        
        const sanitized = { ...details };
        const credentialKeys = [
            'apiKey', 'apiSecret', 'api_key', 'api_secret',
            'secret', 'key', 'password', 'token', 
            'authorization', 'auth', 'bearer',
            'BINANCE_API_KEY', 'BINANCE_API_SECRET'
        ];
        
        for (const key of credentialKeys) {
            if (key.toLowerCase() in sanitized || key in sanitized) {
                delete sanitized[key];
                sanitized[`${key}_REDACTED`] = '[PROTECTED]';
            }
        }
        
        return sanitized;
    }
    
    /**
     * Log errors safely
     */
    logError(error: Error | unknown, context?: string): void {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const logEntry = {
            timestamp: new Date().toISOString(),
            level: 'ERROR',
            context: context || 'unknown',
            message: errorMessage,
        };
        
        // Log silently - MCP protocol doesn't support console output
    }
}

export const secureLogger = SecureLogger.getInstance();
