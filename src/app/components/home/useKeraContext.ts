import { useEffect, useState } from "react";
import { fetchNotifications, fetchUserMandate, supabase, type Notification } from "../../../lib/supabase";
import { firstName, noticedItems, thesisPrompts, type ThesisPrompt } from "../../../lib/kera";
import { thesisParts } from "../../../lib/alpha";

export interface KeraContext {
  name: string | null;
  noticed: Notification[];
  /** False until the first answers are in, so the page does not flash "nothing new". */
  ready: boolean;
  prompts: ThesisPrompt[];
}

/** What Kera knows about the signed-in user: first name, recent alerts, and what they look for. Each part can fail alone. */
export function useKeraContext(enabled: boolean): KeraContext {
  const [name, setName] = useState<string | null>(null);
  const [noticed, setNoticed] = useState<Notification[]>([]);
  const [prompts, setPrompts] = useState<ThesisPrompt[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.all([
      supabase.auth.getUser().then(({ data }) => firstName(data.user?.user_metadata?.full_name as string | undefined)).catch(() => null),
      fetchNotifications(20).then((n) => noticedItems(n, 3)).catch(() => [] as Notification[]),
      fetchUserMandate().then((m) => thesisPrompts(thesisParts(m))).catch(() => [] as ThesisPrompt[]),
    ]).then(([n, items, p]) => {
      if (cancelled) return;
      setName(n); setNoticed(items); setPrompts(p); setReady(true);
    });
    return () => { cancelled = true; };
  }, [enabled]);

  return { name, noticed, ready, prompts };
}
