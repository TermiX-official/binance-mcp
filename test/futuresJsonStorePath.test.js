import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FuturesJsonStore } from "../build/storage/jsonStore.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const expectedPath = join(__dirname, "..", "futures-monitor.json");
const defaultStore = new FuturesJsonStore();

assert.equal(defaultStore.filePath, expectedPath);

console.log("futuresJsonStorePath tests passed");
