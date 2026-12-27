import type { ImapClient, ImapMessageSummary } from "./imap-client.ts";
import { releaseImapClient } from "./imap-session.ts";
import { ImapCallTimings, imapClockMs, imapTimingStore } from "./imap-timing.ts";
import { backgroundRuntime } from "./request-pipeline.ts";

// Only the staging deployment can opt in. No client-controlled environment overrides.
export function yahooSearchFlags() {
  const enabled = Deno.env.get("APP_ENV") === "staging" &&
    Deno.env.get("APP_URL")?.replace(/\/+$/, "") === "https://staging.mcpemails.com";
  return {
    parallel: enabled && (Deno.env.get("YAHOO_SEARCH_PARALLEL") ?? "1") === "1",
    previews: enabled && (Deno.env.get("YAHOO_SEARCH_PREVIEWS") ?? "1") === "1",
  };
}

export type YahooPreview = "standard" | "brief" | "none";
export interface YahooSearch {
  parallel: boolean;
  preview: YahooPreview;
  peer?: YahooFolderReader;
}

interface RankedFolder {
  matches: number;
  size: number;
  summaries: ImapMessageSummary[];
  elapsed: number;
}

/**
 * Read one folder ahead on a separate socket. Only the primary loop commits
 * results, in request order, so ties, offsets and partial pages use the same
 * contiguous prefix as serial search. Never wait for the extra login.
 */
export class YahooFolderReader {
  private readonly controller = new AbortController();
  private client?: ImapClient;
  private used = 0;
  private readonly timing = new ImapCallTimings();

  constructor(primary: ImapClient, private readonly parent: ImapCallTimings | null) {
    const open = primary.openSearchPeer;
    parent?.setFacts({ parallel_eligible: 1, parallel_folders: 0 });
    if (!open) {
      this.fallback();
      return;
    }
    if (parent) parent.peer = this.timing;
    const login = imapTimingStore.run(this.timing, async () => {
      try {
        const peer = await open(this.controller.signal);
        if (!peer) this.fallback();
        else if (this.controller.signal.aborted) peer.destroy();
        else this.client = peer;
      } catch {
        this.fallback();
      }
    });
    backgroundRuntime()?.waitUntil?.(login);
  }

  private fallback() {
    this.parent?.setFacts({ parallel_fallback: 1 });
    this.stop();
  }

  stop() {
    this.controller.abort();
    const peer = this.client;
    this.client = undefined;
    if (peer?.busy) peer.destroy();
    else if (peer) void releaseImapClient(peer);
  }

  read(folder: string, criteria: string, cap: number, rank: boolean): Promise<RankedFolder | null> | undefined {
    const peer = this.client;
    if (!peer) return;
    return imapTimingStore.run(this.timing, async () => {
      const started = imapClockMs();
      try {
        await peer.selectMailbox(folder);
        const size = peer.selectedMessageCount() ?? 0;
        const matches = await peer.uidSearch(criteria);
        const uids = matches.sort((a, b) => b - a).slice(0, cap);
        const summaries = await peer.fetchSummaries(uids, { includePreview: false, rank });
        this.parent?.setFacts({ parallel_folders: ++this.used });
        return { matches: matches.length, size, summaries, elapsed: imapClockMs() - started };
      } catch {
        // Discard all speculative state. The primary retries this folder once
        // through the ordinary deadline and error handling path.
        peer.destroy();
        this.client = undefined;
        this.fallback();
        return null;
      }
    });
  }
}
