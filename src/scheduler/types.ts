// src/scheduler/types.ts

export interface ScheduledOperation {
    id: string;
    type: 'TRADE' | 'DCA' | 'CONDITIONAL';
    status: 'PENDING' | 'EXECUTED' | 'FAILED' | 'CANCELLED';
    createdAt: number;
    executeAt: number;
    executedAt?: number;
    data: any;
    result?: any;
    error?: string;
}

export interface DCASchedule {
    strategyId: string;
    symbol: string;
    amountPerInterval: number;
    intervalHours: number;
    totalIntervals: number;
    completedIntervals: number;
    nextExecutionAt: number;
    status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
    createdAt: number;
    operations: string[]; // IDs of individual operations
}

export interface SchedulerState {
    scheduledOperations: ScheduledOperation[];
    dcaSchedules: DCASchedule[];
    lastCheck: number;
}
