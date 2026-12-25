import { teamById } from '../engine/teams.js';
import { oversText, runRate, type MatchState } from '../engine/state.js';
import { complete, numbersGrounded } from './llm.js';

export interface Summary { game: number; innings: 1 | 2; team: string; summary: string; highlights: string[]; source: 'ai' | 'template' }

/** Highlights are computed from data; the LLM only rewrites the paragraph around them. */
export async function summarise(s: MatchState, innings: 1 | 2): Promise<Summary> {
  const i = s.innings[innings - 1];
  const team = teamById(i.battingTeam).name;
  const bat = [...i.batters].sort((a, b) => b.runs - a.runs)[0];
  const bowl = [...i.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const over = [...i.overs].sort((a, b) => b.runs - a.runs)[0];
  const highlights = [
    `${bat.name} top-scored with ${bat.runs} from ${bat.balls} balls.`,
    `${bowl.name} returned ${bowl.wickets}/${bowl.runs} in ${oversText(bowl.balls)} overs.`,
    `Over ${over.over} was the biggest, worth ${over.runs} runs.`,
  ];
  const base = `${team} made ${i.runs}/${i.wickets} in ${oversText(i.legalBalls)} overs at ${runRate(i.runs, i.legalBalls)} an over.` +
    (innings === 2 && s.result ? ` ${s.result}.` : '');
  const out = await complete(
    'Write a two-sentence cricket innings summary. Use only the facts given and never introduce a number or name that is not there. Plain text.',
    JSON.stringify({ base, highlights }), { maxTokens: 500 });
  const ok = out && out.length < 450 && numbersGrounded(out, base + highlights.join(' '));
  return { game: s.game, innings, team: i.battingTeam, summary: ok ? out : base, highlights, source: ok ? 'ai' : 'template' };
}
