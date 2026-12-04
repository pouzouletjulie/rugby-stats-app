import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  Line,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
  Cell,
} from "recharts";
import { Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  COMPETITION_TYPES,
  TEAMS,
  computeStats,
  teamLabel,
  type MatchEvent,
} from "@/lib/rugby";
import { useAuth } from "@/lib/useAuth";

export const Route = createFileRoute("/_authenticated/stats")({
  component: StatsPage,
});

// ── Constantes ────────────────────────────────────────────────
const PRESSION_KINDS = new Set([
  "chandelle", "box_kick", "par_dessus", "rasant", "renvoi_22", "renvoi_enbut",
]);

const BAR_COLOR = "#2563eb";
const AVG_COLOR = "#dc2626";
const BAR_COLOR_ACCENT = "#ea580c";

// ── Types ─────────────────────────────────────────────────────
type MatchRow = {
  id: string;
  match_date: string;
  opponent: string;
  competition_type: string | null;
  team: string;
  status: string;
};

type MatchMetrics = {
  matchId: string;
  date: string;
  opponent: string;
  label: string;
  toucheReussite: number | null;
  touchesTotal: number;
  meleeReussite: number | null;
  meleesTotal: number;
  essais: number;
  points: number;
  cartonsTotal: number;
  penalites: number;
  plaquages: number;
  turnovers: number;
  japPression: number;
  japPressionGainPct: number | null;
};

type MatchPlayerRow = {
  id: string;
  match_id: string;
  number: number;
  last_name: string | null;
  first_name: string | null;
  nickname: string | null;
  player_id: string | null;
};

const playerKey = (mp: MatchPlayerRow) =>
  mp.player_id ?? `anon:${(mp.last_name ?? "").toLowerCase()}:${(mp.first_name ?? "").toLowerCase()}:${mp.number}`;

const shortName = (mp: MatchPlayerRow) =>
  mp.nickname ||
  [mp.first_name, mp.last_name].filter(Boolean).join(" ") ||
  `#${mp.number}`;

function computeMatchMetrics(match: MatchRow, events: MatchEvent[]): MatchMetrics {
  const stats = computeStats(events);
  const m = stats.sides.meudon;

  // Plaquages : tous les events plaquage côté Meudon (avec ou sans kind)
  const plaquages = events.filter(
    (e) => !e.deleted_at && e.event_type === "plaquage" && e.team_side !== "adversaire",
  ).length;

  // Turnovers gagnés par Meudon : turnover meudon + en_avant adversaire
  const turnovers = events.filter(
    (e) =>
      !e.deleted_at &&
      ((e.event_type === "turnover" && e.team_side === "meudon") ||
        (e.event_type === "en_avant" && e.team_side === "adversaire")),
  ).length;

  // JAP pression
  let japPression = 0;
  let japGain = 0;
  for (const e of events) {
    if (e.deleted_at || e.event_type !== "jeu_au_pied" || e.team_side === "adversaire") continue;
    const kind = String(e.payload?.["kind"] ?? "");
    if (!PRESSION_KINDS.has(kind)) continue;
    japPression += 1;
    if (e.payload?.["gain_terrain"] === true) japGain += 1;
  }

  // Éviter le décalage timezone (new Date("YYYY-MM-DD") = minuit UTC)
  const [, mm, dd] = match.match_date.split("-");
  const label = `${dd}/${mm} ${match.opponent.slice(0, 10).toUpperCase()}`;

  return {
    matchId: match.id,
    date: match.match_date,
    opponent: match.opponent.toUpperCase(),
    label,
    toucheReussite: m.touches > 0 ? Math.round((m.touchesGagnees / m.touches) * 100) : null,
    touchesTotal: m.touches,
    meleeReussite: m.melees > 0 ? Math.round((m.meleesGagnees / m.melees) * 100) : null,
    meleesTotal: m.melees,
    essais: m.essais + m.essaisPenalite,
    points: m.points,
    cartonsTotal: m.cartons.blanc + m.cartons.jaune + m.cartons.bleu + m.cartons.rouge,
    penalites: m.penalitesConcedees,
    plaquages,
    turnovers,
    japPression,
    japPressionGainPct: japPression > 0 ? Math.round((japGain / japPression) * 100) : null,
  };
}

// ── Composant carte métrique ──────────────────────────────────
type ChartPoint = {
  label: string;
  value: number | null;
  opponent: string;
  date: string;
};

function avg(data: ChartPoint[]) {
  const valid = data.filter((d) => d.value !== null);
  if (!valid.length) return null;
  return valid.reduce((s, d) => s + (d.value ?? 0), 0) / valid.length;
}

function MetricBar({
  title,
  data,
  color = BAR_COLOR,
  isPercent = false,
  unit = "",
  note,
}: {
  title: string;
  data: ChartPoint[];
  color?: string;
  isPercent?: boolean;
  unit?: string;
  note?: string;
}) {
  const mean = avg(data);
  const validCount = data.filter((d) => d.value !== null).length;
  if (validCount === 0) return null;

  const fmtValue = (v: number | null) =>
    v === null ? "—" : isPercent ? `${v} %` : `${v}${unit}`;

  return (
    <Card>
      <CardHeader className="pb-1">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <CardTitle className="text-sm font-semibold uppercase tracking-wide">
            {title}
          </CardTitle>
          <span className="text-xs text-muted-foreground">
            Moy.{" "}
            <span className="font-bold tabular-nums text-foreground">
              {mean === null ? "—" : isPercent ? `${mean.toFixed(0)} %` : mean.toFixed(1)}
            </span>
            {note && (
              <span className="ml-1.5 text-muted-foreground/70">{note}</span>
            )}
          </span>
        </div>
      </CardHeader>
      <CardContent className="pt-0 pb-2">
        <ResponsiveContainer width="100%" height={170}>
          <BarChart data={data} margin={{ top: 10, right: 4, bottom: 36, left: -20 }}>
            <XAxis
              dataKey="label"
              tick={{ fontSize: 9, fill: "#6b7280" }}
              angle={-35}
              textAnchor="end"
              interval={0}
            />
            <YAxis
              tick={{ fontSize: 9, fill: "#6b7280" }}
              domain={isPercent ? [0, 100] : [0, "auto"]}
              tickCount={4}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as ChartPoint;
                return (
                  <div className="rounded-lg border bg-popover p-2 shadow-md text-xs">
                    <p className="font-semibold">{d.opponent}</p>
                    <p className="text-muted-foreground">
                      {d.date.split("-").reverse().join("/")}
                    </p>
                    <p className="mt-1 font-bold tabular-nums">{fmtValue(d.value)}</p>
                  </div>
                );
              }}
            />
            {mean !== null && (
              <ReferenceLine
                y={mean}
                stroke={AVG_COLOR}
                strokeDasharray="4 3"
                strokeWidth={1.5}
              />
            )}
            <Bar dataKey="value" radius={[3, 3, 0, 0]}>
              {data.map((d, i) => (
                <Cell
                  key={i}
                  fill={d.value === null ? "#e5e7eb" : color}
                  fillOpacity={d.value === null ? 0.4 : 1}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}

// Carte spéciale : volume + % sur le même graphe (barres + ligne)
function JapComboCard({ data }: { data: Array<{ label: string; volume: number; pct: number | null; opponent: string; date: string }> }) {
  const validPct = data.filter((d) => d.pct !== null);
  const meanPct = validPct.length > 0
    ? validPct.reduce((s, d) => s + (d.pct ?? 0), 0) / validPct.length
    : null;
  const meanVol = data.reduce((s, d) => s + d.volume, 0) / (data.length || 1);

  if (!data.some((d) => d.volume > 0)) return null;

  return (
    <Card>
      <CardHeader className="pb-1">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <CardTitle className="text-sm font-semibold uppercase tracking-wide">
            JAP pression
          </CardTitle>
          <span className="text-xs text-muted-foreground">
            Moy.{" "}
            <span className="font-bold tabular-nums text-foreground">
              {meanVol.toFixed(1)}
            </span>{" "}
            kicks ·{" "}
            <span className="font-bold tabular-nums text-foreground">
              {meanPct !== null ? `${meanPct.toFixed(0)} %` : "—"}
            </span>{" "}
            terrain
          </span>
        </div>
      </CardHeader>
      <CardContent className="pt-0 pb-2">
        <ResponsiveContainer width="100%" height={170}>
          <ComposedChart data={data} margin={{ top: 10, right: 20, bottom: 36, left: -20 }}>
            <XAxis
              dataKey="label"
              tick={{ fontSize: 9, fill: "#6b7280" }}
              angle={-35}
              textAnchor="end"
              interval={0}
            />
            <YAxis
              yAxisId="left"
              tick={{ fontSize: 9, fill: "#6b7280" }}
              domain={[0, "auto"]}
              tickCount={4}
            />
            <YAxis
              yAxisId="right"
              orientation="right"
              tick={{ fontSize: 9, fill: "#6b7280" }}
              domain={[0, 100]}
              tickCount={5}
              tickFormatter={(v) => `${v}%`}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as typeof data[number];
                return (
                  <div className="rounded-lg border bg-popover p-2 shadow-md text-xs">
                    <p className="font-semibold">{d.opponent}</p>
                    <p className="text-muted-foreground">
                      {d.date.split("-").reverse().join("/")}
                    </p>
                    <p className="mt-1">Volume : <span className="font-bold">{d.volume}</span></p>
                    <p>Terrain : <span className="font-bold">{d.pct !== null ? `${d.pct} %` : "—"}</span></p>
                  </div>
                );
              }}
            />
            {meanPct !== null && (
              <ReferenceLine yAxisId="right" y={meanPct} stroke={AVG_COLOR} strokeDasharray="4 3" strokeWidth={1.5} />
            )}
            <Bar yAxisId="left" dataKey="volume" fill={BAR_COLOR_ACCENT} radius={[3, 3, 0, 0]} />
            <Line
              yAxisId="right"
              dataKey="pct"
              stroke="#16a34a"
              strokeWidth={2}
              dot={{ r: 3, fill: "#16a34a" }}
              connectNulls={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
        <p className="text-center text-[10px] text-muted-foreground">
          Barres = volume · Ligne verte = % gain terrain (axe droit)
        </p>
      </CardContent>
    </Card>
  );
}

// ── Page principale ───────────────────────────────────────────
function StatsPage() {
  const { isCoach, coachCategories } = useAuth();

  const defaultTeam = isCoach && coachCategories.length > 0 ? coachCategories[0] : "senior1";
  const [team, setTeam] = useState<string>(defaultTeam);
  const [competition, setCompetition] = useState<string>("all");
  const [excludedMatchIds, setExcludedMatchIds] = useState<Set<string>>(new Set());

  // Chargement des matchs pour l'équipe choisie (tous statuts)
  const matchesQ = useQuery({
    queryKey: ["stats-matches", team],
    queryFn: async () => {
      let q = supabase
        .from("matches")
        .select("id, match_date, opponent, competition_type, team, status")
        .order("match_date", { ascending: true });
      if (team === "senior") {
        q = q.in("team", ["senior1", "senior_reserve"]);
      } else {
        q = q.eq("team", team);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as MatchRow[];
    },
  });

  const matches = useMemo(() => {
    const all = matchesQ.data ?? [];
    return competition === "all"
      ? all
      : all.filter((m) => m.competition_type === competition);
  }, [matchesQ.data, competition]);

  const matchIds = useMemo(() => matches.map((m) => m.id), [matches]);

  // Chargement des events en batch
  const eventsQ = useQuery({
    queryKey: ["stats-events", matchIds],
    enabled: matchIds.length > 0,
    queryFn: async () => {
      const all: MatchEvent[] = [];
      const PAGE = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from("match_events")
          .select("*")
          .in("match_id", matchIds)
          .range(from, from + PAGE - 1);
        if (error) throw error;
        all.push(...((data ?? []) as unknown as MatchEvent[]));
        if (!data || data.length < PAGE) break;
        from += PAGE;
      }
      return all;
    },
  });

  // Chargement de la feuille de match (joueurs)
  const matchPlayersQ = useQuery({
    queryKey: ["stats-match-players", matchIds],
    enabled: matchIds.length > 0,
    queryFn: async () => {
      const all: MatchPlayerRow[] = [];
      const PAGE = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from("match_players")
          .select("id, match_id, number, last_name, first_name, nickname, player_id")
          .in("match_id", matchIds)
          .range(from, from + PAGE - 1);
        if (error) throw error;
        all.push(...((data ?? []) as MatchPlayerRow[]));
        if (!data || data.length < PAGE) break;
        from += PAGE;
      }
      return all;
    },
  });

  // Calcul des métriques par match (uniquement matchs avec au moins 1 événement actif)
  const metrics = useMemo((): MatchMetrics[] => {
    if (!eventsQ.data || !matches.length) return [];
    const byMatch = new Map<string, MatchEvent[]>();
    for (const e of eventsQ.data) {
      const list = byMatch.get(e.match_id) ?? [];
      list.push(e);
      byMatch.set(e.match_id, list);
    }
    return matches
      .filter((m) => {
        const evs = byMatch.get(m.id) ?? [];
        return evs.some((e) => !e.deleted_at);
      })
      .map((m) => computeMatchMetrics(m, byMatch.get(m.id) ?? []));
  }, [matches, eventsQ.data]);

  // Métriques filtrées selon les matchs sélectionnés
  const displayedMetrics = useMemo(
    () => metrics.filter((m) => !excludedMatchIds.has(m.matchId)),
    [metrics, excludedMatchIds],
  );

  // Stats joueurs agrégées (top scorers, effectif, assidus)
  const teamStats = useMemo(() => {
    if (!eventsQ.data || !matchPlayersQ.data || displayedMetrics.length === 0) return null;

    const metricsIds = new Set(displayedMetrics.map((m) => m.matchId));

    // Roster map : match_id → number → {key, name}
    const rosterMap = new Map<string, Map<number, { key: string; name: string }>>();
    const matchesWithRoster = new Set<string>();
    for (const mp of matchPlayersQ.data) {
      if (!metricsIds.has(mp.match_id)) continue;
      if (!rosterMap.has(mp.match_id)) rosterMap.set(mp.match_id, new Map());
      rosterMap.get(mp.match_id)!.set(mp.number, { key: playerKey(mp), name: shortName(mp) });
      matchesWithRoster.add(mp.match_id);
    }

    // Events par match
    const byMatch = new Map<string, MatchEvent[]>();
    for (const e of eventsQ.data) {
      const list = byMatch.get(e.match_id) ?? [];
      list.push(e);
      byMatch.set(e.match_id, list);
    }

    // Agrégation scores par joueur
    const aggMap = new Map<string, { name: string; essais: number; points: number }>();
    for (const [matchId, events] of byMatch) {
      if (!metricsIds.has(matchId)) continue;
      const roster = rosterMap.get(matchId);
      const stats = computeStats(events);
      for (const pStats of stats.players) {
        if (pStats.essais === 0 && pStats.points === 0) continue;
        const info = roster?.get(pStats.number);
        if (!info) continue;
        const prev = aggMap.get(info.key) ?? { name: info.name, essais: 0, points: 0 };
        aggMap.set(info.key, {
          name: info.name,
          essais: prev.essais + pStats.essais,
          points: prev.points + pStats.points,
        });
      }
    }

    const topEssais = [...aggMap.values()].sort((a, b) => b.essais - a.essais).filter((p) => p.essais > 0).slice(0, 3);
    const topPoints = [...aggMap.values()].sort((a, b) => b.points - a.points).filter((p) => p.points > 0).slice(0, 3);

    // Effectif unique
    const uniqueKeys = new Set<string>();
    for (const mp of matchPlayersQ.data) {
      if (metricsIds.has(mp.match_id)) uniqueKeys.add(playerKey(mp));
    }

    // Présents à tous les matchs (avec feuille de match)
    const relevantWithRoster = [...matchesWithRoster];
    const playerToMatches = new Map<string, { name: string; matches: Set<string> }>();
    for (const mp of matchPlayersQ.data) {
      if (!metricsIds.has(mp.match_id)) continue;
      const k = playerKey(mp);
      if (!playerToMatches.has(k)) playerToMatches.set(k, { name: shortName(mp), matches: new Set() });
      playerToMatches.get(k)!.matches.add(mp.match_id);
    }
    const allMatchPlayers =
      relevantWithRoster.length > 0
        ? [...playerToMatches.entries()]
            .filter(([, v]) => relevantWithRoster.every((mid) => v.matches.has(mid)))
            .map(([, v]) => v.name)
            .sort()
        : [];

    return {
      topEssais,
      topPoints,
      uniqueCount: uniqueKeys.size,
      allMatchPlayers,
      rosterMatchCount: relevantWithRoster.length,
    };
  }, [eventsQ.data, matchPlayersQ.data, displayedMetrics]);

  // Listes de compétitions disponibles
  const availableCompetitions = useMemo(() => {
    const seen = new Set<string>();
    for (const m of matchesQ.data ?? []) {
      if (m.competition_type) seen.add(m.competition_type);
    }
    return [...seen].sort();
  }, [matchesQ.data]);

  const isLoading =
    matchesQ.isLoading ||
    (matchIds.length > 0 && (eventsQ.isLoading || matchPlayersQ.isLoading));

  // Helpers pour construire les données chart
  const pts = <K extends keyof MatchMetrics>(key: K): ChartPoint[] =>
    displayedMetrics.map((m) => ({
      label: m.label,
      value: m[key] as number | null,
      opponent: m.opponent,
      date: m.date,
    }));

  const japData = displayedMetrics.map((m) => ({
    label: m.label,
    volume: m.japPression,
    pct: m.japPressionGainPct,
    opponent: m.opponent,
    date: m.date,
  }));

  const printTeamLabel = team === "senior" ? "Seniors (1 + Réserve)" : teamLabel(team);

  return (
    <AppShell>
      {/* ── En-tête impression uniquement ── */}
      <div className="hidden print:block mb-6 border-b pb-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              AS Meudon Rugby
            </p>
            <h1 className="font-display text-3xl font-bold uppercase tracking-wide">
              Statistiques
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">{printTeamLabel}</span>
              {competition !== "all" && <span>· {competition}</span>}
              <span className="text-muted-foreground">
                · {displayedMetrics.length} match{displayedMetrics.length > 1 ? "s" : ""}
              </span>
            </div>
            {excludedMatchIds.size > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                Matchs inclus : {displayedMetrics.map((m) => m.label).join(" · ")}
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" })}
          </p>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-3 print:hidden">
        <h1 className="font-display text-2xl font-bold uppercase tracking-wide">
          Statistiques
        </h1>
        {/* Filtres */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select
            value={team}
            onValueChange={(v) => {
              setTeam(v);
              setCompetition("all");
              setExcludedMatchIds(new Set());
            }}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!isCoach && (
                <SelectItem value="senior">Seniors (1 + Réserve)</SelectItem>
              )}
              {TEAMS.filter((t) => !isCoach || coachCategories.includes(t.value)).map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={competition}
            onValueChange={(v) => {
              setCompetition(v);
              setExcludedMatchIds(new Set());
            }}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toutes compétitions</SelectItem>
              {availableCompetitions.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            className="gap-1.5"
          >
            <Download className="size-4" />
            PDF
          </Button>
        </div>
      </div>

      {isLoading && (
        <p className="py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      )}

      {!isLoading && metrics.length === 0 && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Aucun match trouvé pour ces critères.
        </p>
      )}

      {!isLoading && metrics.length > 0 && (
        <div className="space-y-6">

          {/* ── Sélection des matchs ── */}
          <div className="flex flex-wrap items-center gap-1.5 print:hidden">
            <span className="mr-1 text-xs font-medium text-muted-foreground">Matchs :</span>
            <button
              onClick={() => setExcludedMatchIds(new Set())}
              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                excludedMatchIds.size === 0
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-transparent bg-muted text-muted-foreground hover:bg-muted/70"
              }`}
            >
              Tous
            </button>
            {metrics.map((m) => {
              const excluded = excludedMatchIds.has(m.matchId);
              return (
                <button
                  key={m.matchId}
                  onClick={() =>
                    setExcludedMatchIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(m.matchId)) next.delete(m.matchId);
                      else next.add(m.matchId);
                      return next;
                    })
                  }
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                    excluded
                      ? "border-transparent bg-muted/40 text-muted-foreground/40 line-through"
                      : "border-transparent bg-muted text-foreground hover:bg-muted/70"
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* ── Résumé joueurs ── */}
          {teamStats && (
            <div className="space-y-3">
              {/* Ligne 1 : top essais / top points / total points / effectif */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {/* Top essais */}
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Top marqueurs d'essais
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-2">
                    {teamStats.topEssais.length === 0 ? (
                      <p className="text-xs text-muted-foreground">—</p>
                    ) : (
                      teamStats.topEssais.map((p, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="text-base leading-none">{["🥇", "🥈", "🥉"][i]}</span>
                          <span className="flex-1 truncate text-sm font-medium">{p.name}</span>
                          <span className="tabular-nums text-sm font-bold">{p.essais}</span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                {/* Top points */}
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Top marqueurs de points
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-2">
                    {teamStats.topPoints.length === 0 ? (
                      <p className="text-xs text-muted-foreground">—</p>
                    ) : (
                      teamStats.topPoints.map((p, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="text-base leading-none">{["🥇", "🥈", "🥉"][i]}</span>
                          <span className="flex-1 truncate text-sm font-medium">{p.name}</span>
                          <span className="tabular-nums text-sm font-bold">{p.points} pts</span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                {/* Total points */}
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Points marqués
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 flex flex-col items-center justify-center py-2">
                    <span className="text-4xl font-bold tabular-nums text-sky-600">
                      {displayedMetrics.reduce((s, m) => s + m.points, 0)}
                    </span>
                    <span className="text-xs text-muted-foreground mt-1">
                      sur {displayedMetrics.length} match{displayedMetrics.length > 1 ? "s" : ""}
                    </span>
                  </CardContent>
                </Card>

                {/* Effectif mobilisé */}
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Effectif mobilisé
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 flex flex-col items-center justify-center py-2">
                    <span className="text-4xl font-bold tabular-nums">{teamStats.uniqueCount}</span>
                    <span className="text-xs text-muted-foreground mt-1">
                      joueur{teamStats.uniqueCount > 1 ? "s" : ""} différent{teamStats.uniqueCount > 1 ? "s" : ""}
                    </span>
                  </CardContent>
                </Card>
              </div>

              {/* Ligne 2 : présents à tous les matchs (pleine largeur) */}
              <Card>
                <CardHeader className="pb-1">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Présents à tous les matchs
                    {teamStats.rosterMatchCount > 0 && (
                      <span className="ml-1 font-normal">({teamStats.rosterMatchCount} matchs avec feuille)</span>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  {teamStats.allMatchPlayers.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {teamStats.rosterMatchCount === 0 ? "Aucune feuille de match" : "—"}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {teamStats.allMatchPlayers.map((name) => (
                        <span
                          key={name}
                          className="rounded-full bg-muted px-3 py-1 text-sm font-medium"
                        >
                          {name}
                        </span>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* ── Conquête ── */}
          <section className="print:break-inside-avoid">
            <h2 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-muted-foreground">
              Conquête
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <MetricBar
                title="Réussite touche — Meudon"
                data={displayedMetrics
                  .filter((m) => m.touchesTotal > 0)
                  .map((m) => ({ label: m.label, value: m.toucheReussite, opponent: m.opponent, date: m.date }))}
                isPercent
                color="#2563eb"
                note={`${displayedMetrics.filter((m) => m.touchesTotal > 0).length} matchs`}
              />
              <MetricBar
                title="Réussite mêlée — Meudon"
                data={displayedMetrics
                  .filter((m) => m.meleesTotal > 0)
                  .map((m) => ({ label: m.label, value: m.meleeReussite, opponent: m.opponent, date: m.date }))}
                isPercent
                color="#7c3aed"
                note={`${displayedMetrics.filter((m) => m.meleesTotal > 0).length} matchs`}
              />
            </div>
          </section>

          {/* ── Score ── */}
          <section className="print:break-inside-avoid">
            <h2 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-muted-foreground">
              Score — Meudon
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <MetricBar title="Essais marqués" data={pts("essais")} color="#16a34a" />
              <MetricBar title="Points marqués" data={pts("points")} color="#0891b2" />
            </div>
          </section>

          {/* ── Jeu ── */}
          <section className="print:break-inside-avoid">
            <h2 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-muted-foreground">
              Jeu — Meudon
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <MetricBar title="Plaquages" data={pts("plaquages")} color="#2563eb" />
              <MetricBar
                title="Turnovers / Grattages gagnés"
                data={pts("turnovers")}
                color="#d97706"
              />
              <JapComboCard data={japData} />
            </div>
          </section>

          {/* ── Discipline ── */}
          <section className="print:break-inside-avoid">
            <h2 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-muted-foreground">
              Discipline — Meudon
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <MetricBar title="Cartons" data={pts("cartonsTotal")} color="#dc2626" />
              <MetricBar title="Pénalités concédées" data={pts("penalites")} color="#ea580c" />
            </div>
          </section>

          {/* ── Résumé tableau ── */}
          <section className="print:break-inside-avoid">
            <h2 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-muted-foreground">
              Récapitulatif par match
            </h2>
            <Card>
              <CardContent className="overflow-x-auto pt-4">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                      <th className="py-1.5 pr-3 font-medium">Date</th>
                      <th className="py-1.5 pr-3 font-medium">Adversaire</th>
                      <th className="py-1.5 pr-3 text-right font-medium whitespace-nowrap">Pts</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Ess.</th>
                      <th className="py-1.5 pr-3 text-right font-medium whitespace-nowrap">Touch. %</th>
                      <th className="py-1.5 pr-3 text-right font-medium whitespace-nowrap">Mêlée %</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Plaq.</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Turn.</th>
                      <th className="py-1.5 pr-3 text-right font-medium whitespace-nowrap">JAP</th>
                      <th className="py-1.5 text-right font-medium">Cartons</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {displayedMetrics.map((m) => (
                      <tr key={m.matchId} className="border-b last:border-0 hover:bg-muted/30">
                        <td className="py-1.5 pr-3 text-xs text-muted-foreground">
                          {m.date.split("-").reverse().slice(0, 2).join("/")}
                        </td>
                        <td className="py-1.5 pr-3 font-medium max-w-[120px] truncate">{m.opponent}</td>
                        <td className="py-1.5 pr-3 text-right font-semibold">{m.points}</td>
                        <td className="py-1.5 pr-3 text-right">{m.essais}</td>
                        <td className="py-1.5 pr-3 text-right">
                          {m.toucheReussite !== null ? `${m.toucheReussite} %` : "—"}
                        </td>
                        <td className="py-1.5 pr-3 text-right">
                          {m.meleeReussite !== null ? `${m.meleeReussite} %` : "—"}
                        </td>
                        <td className="py-1.5 pr-3 text-right">{m.plaquages || "—"}</td>
                        <td className="py-1.5 pr-3 text-right">{m.turnovers || "—"}</td>
                        <td className="py-1.5 pr-3 text-right">
                          {m.japPression > 0
                            ? `${m.japPression}${m.japPressionGainPct !== null ? ` (${m.japPressionGainPct}%)` : ""}`
                            : "—"}
                        </td>
                        <td className="py-1.5 text-right">{m.cartonsTotal || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </section>
        </div>
      )}
    </AppShell>
  );
}
