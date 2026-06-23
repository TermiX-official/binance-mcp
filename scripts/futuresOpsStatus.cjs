#!/usr/bin/env node

const { readFileSync, readdirSync, statSync } = require("node:fs");
const { userInfo } = require("node:os");
const { basename, resolve } = require("node:path");

const ecosystemConfig = require("../ecosystem.config.cjs");
const packageJson = require("../package.json");

const repoRoot = resolve(__dirname, "..");
const defaultPm2Home = resolve(repoRoot, ".pm2");

process.env.PM2_HOME = process.env.PM2_HOME ?? defaultPm2Home;
const pm2Home = process.env.PM2_HOME;

const UX = require(resolve(repoRoot, "node_modules", "pm2", "lib", "API", "UX"));
const currentUsername = process.env.USER ?? process.env.USERNAME ?? userInfo().username;

function getWorkers() {
    return ecosystemConfig.apps.map((app) => ({
        args: Array.isArray(app.args) ? app.args : [],
        name: app.name,
        script: app.script,
        scriptBasename: basename(app.script)
    }));
}

function readProcessTable() {
    return readProcessTableDetailed().map(({ command, pid }) => ({
        command,
        pid
    }));
}

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getWorkerPidFilePattern(worker) {
    return new RegExp(`^${escapeRegExp(worker.name)}(?:-\\d+)?\\.pid$`);
}

function readProcessTableDetailed() {
    const pidDir = resolve(pm2Home, "pids");
    let files = [];

    try {
        files = readdirSync(pidDir);
    } catch (error) {
        if (error && error.code === "ENOENT") {
            return [];
        }

        throw error;
    }

    return getWorkers()
        .map((worker) => {
            const pidFileName = files.find((file) => getWorkerPidFilePattern(worker).test(file));

            if (!pidFileName) {
                return null;
            }

            const pidFilePath = resolve(pidDir, pidFileName);

            let pid = Number.NaN;
            try {
                pid = Number.parseInt(readFileSync(pidFilePath, "utf8").trim(), 10);
            } catch {
                return null;
            }

            if (!Number.isInteger(pid) || pid <= 0) {
                return null;
            }

            try {
                process.kill(pid, 0);
            } catch (error) {
                if (!error || error.code !== "EPERM") {
                    return null;
                }
            }

            let startedAt = Date.now();
            try {
                startedAt = statSync(pidFilePath).mtimeMs;
            } catch {
                // Keep the default value when the pid file metadata is unavailable.
            }

            return {
                command: `node ${worker.script}`,
                cpu: 0,
                memoryBytes: 0,
                pid,
                startedAt
            };
        })
        .filter(Boolean);
}

function matchesWorkerProcess(command, worker) {
    const normalizedCommand = command.replace(/\\/g, "/");
    const normalizedScript = worker.script.replace(/\\/g, "/");

    return (
        normalizedCommand.includes(normalizedScript) ||
        normalizedCommand.includes(`/${worker.scriptBasename}`) ||
        normalizedCommand.includes(worker.scriptBasename)
    );
}

function resolveWorkerStatuses(processes, workers = getWorkers()) {
    return workers.map((worker) => {
        const match = processes.find((proc) => matchesWorkerProcess(proc.command, worker));

        return {
            command: match ? match.command : null,
            name: worker.name,
            pid: match ? match.pid : null,
            script: worker.script,
            status: match ? "online" : "stopped"
        };
    });
}

function findProcessSnapshot(processes, worker) {
    return processes.find((proc) => matchesWorkerProcess(proc.command, worker)) ?? null;
}

function buildPm2ProcessEntries(processes, workers = getWorkers()) {
    return workers.map((worker, index) => {
        const snapshot = findProcessSnapshot(processes, worker);
        const online = snapshot !== null;

        return {
            monit: {
                cpu: online ? snapshot.cpu : 0,
                memory: online ? snapshot.memoryBytes : 0
            },
            name: worker.name,
            pid: online ? snapshot.pid : 0,
            pm2_env: {
                exec_mode: "fork_mode",
                name: worker.name,
                namespace: "default",
                pm_cwd: repoRoot,
                pm_err_log_path: resolve(pm2Home, "logs", `${worker.name}-error.log`),
                pm_exec_path: worker.script,
                pm_id: index,
                pm_out_log_path: resolve(pm2Home, "logs", `${worker.name}-out.log`),
                pm_pid_path: resolve(pm2Home, "pids", `${worker.name}.pid`),
                pm_uptime: online ? snapshot.startedAt : 0,
                pmx_module: false,
                restart_time: 0,
                status: online ? "online" : "stopped",
                uid: currentUsername,
                username: currentUsername,
                version: packageJson.version,
                watch: false
            }
        };
    });
}

function renderPm2Status(processEntries) {
    if (process.stdout.isTTY === false) {
        UX.list_min(processEntries);
        return;
    }

    UX.list(processEntries, null);
}

function printCurrentStatus(options = {}) {
    const workers = options.workers ?? getWorkers();
    const processes = options.processes ?? readProcessTableDetailed();
    const statuses = resolveWorkerStatuses(processes, workers);
    const entries = buildPm2ProcessEntries(processes, workers);

    renderPm2Status(entries);

    return statuses;
}

function main() {
    try {
        printCurrentStatus();
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
}

if (require.main === module) {
    main();
}

module.exports = {
    buildPm2ProcessEntries,
    getWorkers,
    main,
    matchesWorkerProcess,
    printCurrentStatus,
    readProcessTable,
    readProcessTableDetailed,
    resolveWorkerStatuses
};
