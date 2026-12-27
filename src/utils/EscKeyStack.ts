export type EscLayerTier = "dropdown" | "modal" | "popup" | "settings" | "fullscreen";

export const ESC_TIER_PRIORITY: Readonly<Record<EscLayerTier, number>> = {
    dropdown: 50,
    modal: 40,
    popup: 30,
    settings: 20,
    fullscreen: 10,
};

export interface EscLayerEntry {
    id: string;
    tier: EscLayerTier;
    isOpen: () => boolean;
    close: () => void;
}

interface InternalEscEntry extends EscLayerEntry {
    seq: number;
}

/**
 * Strict LIFO Escape-key coordinator with deterministic tier tie-breaking:
 * dropdown -> modal -> popup -> settings -> fullscreen.
 */
export class EscKeyStack {
    private entries = new Map<string, InternalEscEntry>();
    private seqCounter = 0;

    public push(entry: EscLayerEntry): void {
        const seq = ++this.seqCounter;
        this.entries.set(entry.id, { ...entry, seq });
    }

    public remove(id: string): boolean {
        return this.entries.delete(id);
    }

    public clear(): void {
        this.entries.clear();
    }

    public size(): number {
        return this.entries.size;
    }

    public peekTopOpen(): EscLayerEntry | null {
        let best: InternalEscEntry | null = null;
        for (const entry of this.entries.values()) {
            let open = false;
            try {
                open = Boolean(entry.isOpen());
            } catch {
                open = false;
            }
            if (!open) continue;

            if (!best) {
                best = entry;
                continue;
            }
            if (entry.seq > best.seq) {
                best = entry;
            } else if (entry.seq === best.seq && ESC_TIER_PRIORITY[entry.tier] > ESC_TIER_PRIORITY[best.tier]) {
                best = entry;
            }
        }
        return best;
    }

    public dismissTop(): EscLayerEntry | null {
        const top = this.peekTopOpen();
        if (!top) return null;

        try {
            top.close();
        } catch {
            // Keep stack resilient even if a close callback throws
        }

        try {
            if (!top.isOpen()) {
                this.entries.delete(top.id);
            }
        } catch {
            this.entries.delete(top.id);
        }

        return top;
    }
}

export interface TieredEscTarget {
    id: string;
    tier: EscLayerTier;
}

/**
 * Selects the highest-priority fallback target using strict order:
 * dropdown -> modal -> popup -> settings -> fullscreen.
 */
export function selectHighestPriorityEscTarget<T extends TieredEscTarget>(targets: readonly T[]): T | null {
    if (targets.length === 0) return null;
    let best = targets[0];
    for (let i = 1; i < targets.length; i++) {
        if (ESC_TIER_PRIORITY[targets[i].tier] > ESC_TIER_PRIORITY[best.tier]) {
            best = targets[i];
        }
    }
    return best;
}
