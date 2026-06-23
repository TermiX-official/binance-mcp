import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FuturesMonitorStoreSchema } from "../types/futuresPersistence.js";

const DEFAULT_STORE_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../../futures-monitor.json");

export class FuturesJsonStore {
    readonly filePath: string;
    private writeQueue: Promise<unknown> = Promise.resolve();

    constructor(filePath = process.env.FUTURES_MONITOR_DB_PATH ?? DEFAULT_STORE_PATH) {
        this.filePath = resolve(filePath);
    }

    async read(): Promise<FuturesMonitorStoreSchema> {
        try {
            const raw = await readFile(this.filePath, "utf8");
            return normalizeStore(JSON.parse(raw));
        } catch (error) {
            if (isMissingFileError(error)) return emptyStore();
            throw error;
        }
    }

    async write(store: FuturesMonitorStoreSchema): Promise<void> {
        await mkdir(dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.tmp`;
        await writeFile(tempPath, `${JSON.stringify(normalizeStore(store), null, 2)}\n`, "utf8");
        await rename(tempPath, this.filePath);
    }

    async update<T>(updater: (store: FuturesMonitorStoreSchema) => T | Promise<T>): Promise<T> {
        const run = async () => {
            const store = await this.read();
            const result = await updater(store);
            await this.write(store);
            return result;
        };

        const next = this.writeQueue.then(run, run);
        this.writeQueue = next.catch(() => undefined);
        return next;
    }
}

export function emptyStore(): FuturesMonitorStoreSchema {
    return {
        version: 1,
        analyses: [],
        entrySignals: [],
        paperPositions: [],
        positionEvents: [],
        alertDeliveries: [],
        executionAuditLogs: []
    };
}

function normalizeStore(value: Partial<FuturesMonitorStoreSchema>): FuturesMonitorStoreSchema {
    return {
        version: 1,
        analyses: Array.isArray(value.analyses) ? value.analyses : [],
        entrySignals: Array.isArray(value.entrySignals) ? value.entrySignals : [],
        paperPositions: Array.isArray(value.paperPositions) ? value.paperPositions : [],
        positionEvents: Array.isArray(value.positionEvents) ? value.positionEvents : [],
        alertDeliveries: Array.isArray(value.alertDeliveries) ? value.alertDeliveries : [],
        executionAuditLogs: Array.isArray(value.executionAuditLogs) ? value.executionAuditLogs : []
    };
}

function isMissingFileError(error: unknown): boolean {
    return typeof error === "object"
        && error !== null
        && "code" in error
        && (error as { code?: string }).code === "ENOENT";
}
