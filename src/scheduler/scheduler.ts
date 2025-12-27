// src/scheduler/scheduler.ts
import { SchedulerPersistence } from './persistence.js';
import { OperationExecutor } from './executor.js';
import { spotClient } from '../config/binanceClient.js';

export class TradingScheduler {
    private persistence: SchedulerPersistence;
    private executor: OperationExecutor;
    private interval: NodeJS.Timeout | null = null;
    private checkIntervalMs: number = 60000; // Check every minute

    constructor() {
        this.persistence = new SchedulerPersistence();
        this.executor = new OperationExecutor();
    }

    start(): void {
        if (this.interval) {
            return;
        }
        
        // Run immediately
        this.check();
        
        // Then run every minute
        this.interval = setInterval(() => {
            this.check();
        }, this.checkIntervalMs);
    }

    stop(): void {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }
    }

    private async check(): Promise<void> {
        const now = Date.now();
        this.persistence.updateLastCheck();

        try {
            // Check scheduled operations
            await this.checkScheduledOperations(now);
            
            // Check DCA schedules
            await this.checkDCASchedules(now);
        } catch (error) {
            console.error('Error in scheduler check:', error);
        }
    }

    private async checkScheduledOperations(now: number): Promise<void> {
        const pending = this.persistence.getPendingOperations();
        
        for (const operation of pending) {
            if (operation.executeAt <= now) {
                try {
                    let result;
                    
                    switch (operation.type) {
                        case 'TRADE':
                            result = await this.executor.executeScheduledTrade(operation);
                            break;
                        case 'CONDITIONAL':
                            result = await this.executor.executeConditionalOrder(operation);
                            break;
                        default:
                            throw new Error(`Unknown operation type: ${operation.type}`);
                    }

                    this.persistence.updateOperation(operation.id, {
                        status: 'EXECUTED',
                        executedAt: now,
                        result
                    });
                } catch (error) {
                    const errorMessage = error instanceof Error ? error.message : String(error);
                    
                    this.persistence.updateOperation(operation.id, {
                        status: 'FAILED',
                        executedAt: now,
                        error: errorMessage
                    });
                }
            }
        }
    }

    private async checkDCASchedules(now: number): Promise<void> {
        const activeSchedules = this.persistence.getActiveDCASchedules();

        for (const schedule of activeSchedules) {
            if (schedule.nextExecutionAt <= now) {
                try {
                    // Create operation for this DCA interval
                    const operation = {
                        id: `DCA_${schedule.strategyId}_${schedule.completedIntervals + 1}`,
                        type: 'DCA' as const,
                        status: 'PENDING' as const,
                        createdAt: now,
                        executeAt: now,
                        data: {
                            strategyId: schedule.strategyId,
                            symbol: schedule.symbol,
                            amountPerInterval: schedule.amountPerInterval,
                            interval: schedule.completedIntervals + 1
                        }
                    };

                    const result = await this.executor.executeDCAOrder(schedule, operation);

                    // Update operation as executed
                    this.persistence.addScheduledOperation({
                        ...operation,
                        status: 'EXECUTED',
                        executedAt: now,
                        result
                    });

                    // Update DCA schedule
                    const completedIntervals = schedule.completedIntervals + 1;
                    const isCompleted = completedIntervals >= schedule.totalIntervals;

                    this.persistence.updateDCASchedule(schedule.strategyId, {
                        completedIntervals,
                        nextExecutionAt: now + (schedule.intervalHours * 60 * 60 * 1000),
                        status: isCompleted ? 'COMPLETED' : 'ACTIVE',
                        operations: [...schedule.operations, operation.id]
                    });
                } catch (error) {
                    const errorMessage = error instanceof Error ? error.message : String(error);
                }
            }
        }
    }

    getStatus() {
        const state = this.persistence.getState();
        return {
            running: this.interval !== null,
            lastCheck: state.lastCheck,
            pendingOperations: state.scheduledOperations.filter(op => op.status === 'PENDING').length,
            activeDCASchedules: state.dcaSchedules.filter(s => s.status === 'ACTIVE').length,
            totalOperations: state.scheduledOperations.length,
            totalDCASchedules: state.dcaSchedules.length
        };
    }
}

// Global scheduler instance
export const globalScheduler = new TradingScheduler();
