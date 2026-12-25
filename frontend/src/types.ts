export interface Team { id: string; name: string; short: string; players: string[] }
export interface MatchInfo { id: string; title: string; status: string; teams: Team[]; overs: number; game: number; seq: number }
export interface Batter { name: string; runs: number; balls: number; fours: number; sixes: number; out: string | null }
export interface Bowler { name: string; balls: number; runs: number; wickets: number; maidens: number }
export interface Innings {
  number: 1 | 2; battingTeam: string; bowlingTeam: string; runs: number; wickets: number; legalBalls: number; extras: number;
  batters: Batter[]; bowlers: Bowler[]; striker: string | null; nonStriker: string | null; bowler: string | null;
  overs: { over: number; runs: number; wickets: number; bowler: string }[]; thisOver: string[];
  fallOfWickets: { player: string; score: number; wicket: number; overs: string }[];
  partnership: { runs: number; balls: number }; freeHit: boolean; completed: boolean; oversText: string; runRate: number;
}
export interface MatchState {
  game: number; seq: number; maxOvers: number; innings: Innings[]; completed: boolean; result: string | null;
  chase: { target: number; runsNeeded: number; ballsLeft: number; requiredRate: number } | null;
  nextPrediction: { innings: 1 | 2; over: number };
}
export interface Ball {
  type: 'ball'; seq: number; game: number; innings: number; over: number; ball: number; legal: boolean; label: string;
  battingTeam: string; batter: string; bowler: string; runs: number; batRuns: number; wicket: { player: string; type: string } | null;
  score: { runs: number; wickets: number; overs: string }; commentary: string; commentarySource: string;
}
export interface ChatMessage { id: number; userId: number; name: string; text: string; createdAt: string }
export interface Summary { game: number; innings: number; team: string; summary: string; highlights: string[]; source: string }
export interface User { id: number; email: string; name: string; role: 'fan' | 'admin' }
export interface Prediction { game: number; innings: number; over: number; bucket: string; points: number | null; actualRuns: number | null }
export interface LeaderRow { rank: number; userId: number; name: string; points: number; exact: number; predictions: number }
export interface Session { token: string; user: User }
