import {
    FuturesAlertDeliveryInput,
    FuturesAlertDestination,
    FuturesAlertPayload,
    FuturesAlertSendResult
} from "../../types/futuresAlerts.js";
import { FuturesMonitorRepository } from "../../storage/futuresRepositories.js";

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type FuturesAlertServiceOptions = {
    fetchFn?: FetchLike;
    repository?: FuturesMonitorRepository;
    destinations?: FuturesAlertDestination[];
    enabled?: boolean;
};

export async function dispatchFuturesAlert(
    alert: FuturesAlertPayload,
    relatedId?: string,
    options: FuturesAlertServiceOptions = {}
): Promise<FuturesAlertSendResult[]> {
    const enabled = options.enabled ?? process.env.FUTURES_ALERTS_ENABLED !== "false";
    if (!enabled) return [];

    const destinations = options.destinations ?? getConfiguredDestinations();
    if (destinations.length === 0) return [];

    const fetchFn = options.fetchFn ?? fetch;
    const repository = options.repository ?? new FuturesMonitorRepository();
    const results: FuturesAlertSendResult[] = [];

    for (const destination of destinations) {
        const result = await sendToDestination(alert, destination, fetchFn);
        results.push(result);
        await repository.recordAlertDelivery(toDeliveryInput(alert, result, relatedId));
    }

    return results;
}

export function getConfiguredDestinations(env: NodeJS.ProcessEnv = process.env): FuturesAlertDestination[] {
    const destinations: FuturesAlertDestination[] = [];

    if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
        destinations.push({
            channel: "telegram",
            url: `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
            label: `telegram:${env.TELEGRAM_CHAT_ID}`,
            chatId: env.TELEGRAM_CHAT_ID
        });
    }

    if (env.DISCORD_WEBHOOK_URL) {
        destinations.push({
            channel: "discord",
            url: env.DISCORD_WEBHOOK_URL,
            label: "discord:webhook"
        });
    }

    if (env.FUTURES_ALERT_WEBHOOK_URL) {
        destinations.push({
            channel: "webhook",
            url: env.FUTURES_ALERT_WEBHOOK_URL,
            label: "generic:webhook"
        });
    }

    return destinations;
}

async function sendToDestination(
    alert: FuturesAlertPayload,
    destination: FuturesAlertDestination,
    fetchFn: FetchLike
): Promise<FuturesAlertSendResult> {
    try {
        const response = await fetchFn(destination.url, {
            method: "POST",
            headers: {
                "content-type": "application/json"
            },
            body: JSON.stringify(bodyForDestination(alert, destination))
        });

        if (!response.ok) {
            const body = await response.text().catch(() => "");
            return {
                channel: destination.channel,
                destination: destination.label,
                status: "FAILED",
                statusCode: response.status,
                errorMessage: body.slice(0, 500) || response.statusText
            };
        }

        return {
            channel: destination.channel,
            destination: destination.label,
            status: "SENT",
            statusCode: response.status
        };
    } catch (error) {
        return {
            channel: destination.channel,
            destination: destination.label,
            status: "FAILED",
            errorMessage: error instanceof Error ? error.message : String(error)
        };
    }
}

function bodyForDestination(alert: FuturesAlertPayload, destination: FuturesAlertDestination): Record<string, unknown> {
    if (destination.channel === "telegram") {
        return {
            chat_id: destination.chatId,
            text: alert.message,
            disable_web_page_preview: true
        };
    }

    if (destination.channel === "discord") {
        return {
            content: alert.message
        };
    }

    return {
        ...alert,
        deliveredAt: new Date().toISOString()
    };
}

function toDeliveryInput(
    alert: FuturesAlertPayload,
    result: FuturesAlertSendResult,
    relatedId?: string
): FuturesAlertDeliveryInput {
    return {
        alertKind: alert.kind,
        channel: result.channel,
        destination: result.destination,
        status: result.status,
        statusCode: result.statusCode,
        errorMessage: result.errorMessage,
        symbol: alert.symbol,
        relatedId
    };
}
