// src/scheduler/executor.ts
import { spotClient } from '../config/binanceClient.js';
import { ScheduledOperation } from './types.js';
import { secureLogger } from '../utils/secureLogger.js';

export class OperationExecutor {
    async executeScheduledTrade(operation: ScheduledOperation): Promise<any> {
        const { symbol, side, quantity, quoteOrderQty, strategy } = operation.data;

        try {
            secureLogger.logTradeOperation({
                symbol,
                side,
                orderType: `SCHEDULED_${strategy}_EXECUTED`,
                quantity: quantity || quoteOrderQty
            });

            // Execute the trade
            const orderParams: any = {
                symbol,
                side,
                type: 'MARKET'
            };

            if (quantity) {
                orderParams.quantity = quantity;
            } else if (quoteOrderQty) {
                orderParams.quoteOrderQty = quoteOrderQty;
            }

            const response = await spotClient.restAPI.newOrder(orderParams);
            const result = await response.data();

            return {
                success: true,
                orderId: (result as any).orderId,
                executedQty: (result as any).executedQty,
                cummulativeQuoteQty: (result as any).cummulativeQuoteQty,
                status: (result as any).status
            };
        } catch (error) {
            console.error('Error executing scheduled trade:', error);
            throw error;
        }
    }

    async executeDCAOrder(schedule: any, operation: ScheduledOperation): Promise<any> {
        const { symbol, amountPerInterval } = schedule;

        try {
            secureLogger.logTradeOperation({
                symbol,
                side: 'BUY',
                orderType: 'DCA_INTERVAL_EXECUTED',
                quantity: amountPerInterval
            });

            const response = await spotClient.restAPI.newOrder({
                symbol,
                side: 'BUY',
                type: 'MARKET',
                quoteOrderQty: amountPerInterval,
                quantity: 0,
                stopPrice: 0
            } as any);

            const result = await response.data();

            return {
                success: true,
                orderId: (result as any).orderId,
                executedQty: (result as any).executedQty,
                cummulativeQuoteQty: (result as any).cummulativeQuoteQty
            };
        } catch (error) {
            console.error('Error executing DCA order:', error);
            throw error;
        }
    }

    async executeConditionalOrder(operation: ScheduledOperation): Promise<any> {
        const { symbol, side, quantity, quoteOrderQty, orderType } = operation.data;

        try {
            secureLogger.logTradeOperation({
                symbol,
                side,
                orderType: `CONDITIONAL_${orderType}_EXECUTED`,
                quantity: quantity || quoteOrderQty
            });

            const orderParams: any = {
                symbol,
                side,
                type: orderType === 'LIMIT' ? 'LIMIT' : 'MARKET'
            };

            if (quantity) {
                orderParams.quantity = quantity;
            } else if (quoteOrderQty) {
                orderParams.quoteOrderQty = quoteOrderQty;
            }

            if (orderType === 'LIMIT' && operation.data.limitPrice) {
                orderParams.price = operation.data.limitPrice;
                orderParams.timeInForce = operation.data.timeInForce || 'GTC';
            }

            const response = await spotClient.restAPI.newOrder(orderParams);
            const result = await response.data();

            return {
                success: true,
                orderId: (result as any).orderId,
                executedQty: (result as any).executedQty,
                status: (result as any).status
            };
        } catch (error) {
            console.error('Error executing conditional order:', error);
            throw error;
        }
    }
}
