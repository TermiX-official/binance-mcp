// src/scheduler/persistence.ts
import * as fs from 'fs';
import * as path from 'path';
import { SchedulerState, ScheduledOperation, DCASchedule } from './types.js';

const SCHEDULER_FILE = path.join(process.cwd(), 'scheduler-state.json');

export class SchedulerPersistence {
    private static instance: SchedulerPersistence;
    private state: SchedulerState = {
        scheduledOperations: [],
        dcaSchedules: [],
        lastCheck: Date.now()
    };

    constructor() {
        if (SchedulerPersistence.instance) {
            return SchedulerPersistence.instance;
        }
        this.state = this.load();
        SchedulerPersistence.instance = this;
    }

    private load(): SchedulerState {
        try {
            if (fs.existsSync(SCHEDULER_FILE)) {
                const data = fs.readFileSync(SCHEDULER_FILE, 'utf-8');
                return JSON.parse(data);
            }
        } catch (error) {
            console.error('Error loading scheduler state:', error);
        }
        
        return {
            scheduledOperations: [],
            dcaSchedules: [],
            lastCheck: Date.now()
        };
    }

    private save(): void {
        try {
            fs.writeFileSync(SCHEDULER_FILE, JSON.stringify(this.state, null, 2));
        } catch (error) {
            console.error('Error saving scheduler state:', error);
        }
    }

    addScheduledOperation(operation: ScheduledOperation): void {
        this.state.scheduledOperations.push(operation);
        this.save();
    }

    updateOperation(id: string, updates: Partial<ScheduledOperation>): void {
        const op = this.state.scheduledOperations.find(o => o.id === id);
        if (op) {
            Object.assign(op, updates);
            this.save();
        }
    }

    getPendingOperations(): ScheduledOperation[] {
        return this.state.scheduledOperations.filter(op => op.status === 'PENDING');
    }

    addDCASchedule(schedule: DCASchedule): void {
        this.state.dcaSchedules.push(schedule);
        this.save();
    }

    updateDCASchedule(strategyId: string, updates: Partial<DCASchedule>): void {
        const schedule = this.state.dcaSchedules.find(s => s.strategyId === strategyId);
        if (schedule) {
            Object.assign(schedule, updates);
            this.save();
        }
    }

    getActiveDCASchedules(): DCASchedule[] {
        return this.state.dcaSchedules.filter(s => s.status === 'ACTIVE');
    }

    updateLastCheck(): void {
        this.state.lastCheck = Date.now();
        this.save();
    }

    getState(): SchedulerState {
        return this.state;
    }
}
