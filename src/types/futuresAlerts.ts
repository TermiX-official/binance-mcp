export type FuturesAlertKind =
    | "ENTRY_SIGNAL"
    | "POSITION_EVENT"
    | "POSITION_CLOSED"
    | "PERFORMANCE_REPORT"
    | "TEST";

export type FuturesAlertChannel = "telegram" | "discord" | "webhook";

export type FuturesAlertPayload = {
    kind: FuturesAlertKind;
    title: string;
    message: string;
    symbol?: string;
    metadata?: Record<string, unknown>;
};

export type FuturesAlertDestination = {
    channel: FuturesAlertChannel;
    url: string;
    label: string;
    chatId?: string;
};

export type FuturesAlertDeliveryRecord = {
    id: string;
    alertKind: FuturesAlertKind;
    channel: FuturesAlertChannel;
    destination: string;
    status: "SENT" | "FAILED" | "SKIPPED";
    statusCode?: number;
    errorMessage?: string;
    symbol?: string;
    relatedId?: string;
    createdAt: string;
};

export type FuturesAlertDeliveryInput = Omit<FuturesAlertDeliveryRecord, "id" | "createdAt">;

export type FuturesAlertSendResult = {
    channel: FuturesAlertChannel;
    destination: string;
    status: "SENT" | "FAILED" | "SKIPPED";
    statusCode?: number;
    errorMessage?: string;
};
