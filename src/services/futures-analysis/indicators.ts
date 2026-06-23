import { Candle } from "../../types/binanceFutures.js";
import { IndicatorSnapshot, MacdSnapshot } from "../../types/futuresAnalysis.js";

export function buildIndicatorSnapshot(candles: Candle[]): IndicatorSnapshot {
    if (candles.length < 30) {
        throw new Error(`At least 30 candles are required for analysis. Received ${candles.length}.`);
    }

    const closes = candles.map((candle) => candle.close);
    const volumes = candles.map((candle) => candle.volume);
    const lastClose = closes[closes.length - 1];
    const previousClose = closes[closes.length - 2] ?? lastClose;
    const priorCandles = candles.slice(0, -1);
    const supportWindow = priorCandles.slice(-50);
    const resistanceWindow = priorCandles.slice(-50);
    const volumeWindow = volumes.slice(-21, -1);
    const volumeSma20 = sma(volumeWindow);
    const latestVolume = volumes[volumes.length - 1] ?? 0;

    return {
        lastClose,
        previousClose,
        ema9: latestEma(closes, 9),
        ema21: latestEma(closes, 21),
        ema50: latestEma(closes, 50),
        ema200: latestEma(closes, 200),
        rsi14: rsi(closes, 14),
        macd: macd(closes),
        atr14: atr(candles, 14),
        volumeSma20,
        relativeVolume: volumeSma20 > 0 ? latestVolume / volumeSma20 : 0,
        support: Math.min(...supportWindow.map((candle) => candle.low)),
        resistance: Math.max(...resistanceWindow.map((candle) => candle.high)),
        candles: candles.length
    };
}

export function sma(values: number[]): number {
    const cleanValues = values.filter(Number.isFinite);
    if (cleanValues.length === 0) return 0;
    return cleanValues.reduce((total, value) => total + value, 0) / cleanValues.length;
}

export function latestEma(values: number[], period: number): number {
    const series = emaSeries(values, period);
    return series[series.length - 1] ?? values[values.length - 1] ?? 0;
}

export function emaSeries(values: number[], period: number): number[] {
    if (values.length === 0) return [];
    const multiplier = 2 / (period + 1);
    const seedLength = Math.min(period, values.length);
    let previous = sma(values.slice(0, seedLength));
    const result: number[] = [];

    for (let index = 0; index < values.length; index += 1) {
        if (index < seedLength - 1) {
            result.push(previous);
            continue;
        }
        previous = index === seedLength - 1
            ? previous
            : (values[index] - previous) * multiplier + previous;
        result.push(previous);
    }

    return result;
}

export function rsi(values: number[], period: number): number {
    if (values.length <= period) return 50;

    let gains = 0;
    let losses = 0;
    for (let index = 1; index <= period; index += 1) {
        const change = values[index] - values[index - 1];
        if (change >= 0) gains += change;
        else losses -= change;
    }

    let averageGain = gains / period;
    let averageLoss = losses / period;

    for (let index = period + 1; index < values.length; index += 1) {
        const change = values[index] - values[index - 1];
        const gain = Math.max(change, 0);
        const loss = Math.max(-change, 0);
        averageGain = ((averageGain * (period - 1)) + gain) / period;
        averageLoss = ((averageLoss * (period - 1)) + loss) / period;
    }

    if (averageLoss === 0) return 100;
    const relativeStrength = averageGain / averageLoss;
    return 100 - (100 / (1 + relativeStrength));
}

export function macd(values: number[]): MacdSnapshot {
    if (values.length < 35) return { macd: 0, signal: 0, histogram: 0 };

    const ema12 = emaSeries(values, 12);
    const ema26 = emaSeries(values, 26);
    const macdLine = values.map((_, index) => (ema12[index] ?? 0) - (ema26[index] ?? 0));
    const signalLine = emaSeries(macdLine, 9);
    const macdValue = macdLine[macdLine.length - 1] ?? 0;
    const signalValue = signalLine[signalLine.length - 1] ?? 0;

    return {
        macd: macdValue,
        signal: signalValue,
        histogram: macdValue - signalValue
    };
}

export function atr(candles: Candle[], period: number): number {
    if (candles.length < 2) return 0;

    const trueRanges: number[] = [];
    for (let index = 1; index < candles.length; index += 1) {
        const current = candles[index];
        const previous = candles[index - 1];
        trueRanges.push(Math.max(
            current.high - current.low,
            Math.abs(current.high - previous.close),
            Math.abs(current.low - previous.close)
        ));
    }

    return sma(trueRanges.slice(-period));
}
