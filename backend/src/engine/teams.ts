export interface Team { id: string; name: string; short: string; players: string[] }

// Fictional sides: the demo never attributes made-up numbers to real cricketers.
// Order is the batting order; the last five can bowl.
export const TEAMS: [Team, Team] = [
  {
    id: 'mum', name: 'Mumbai Monsoon', short: 'MUM',
    players: ['Aarav Sethi', 'Kabir Nair', 'Vihaan Rao', 'Ishaan Kulkarni', 'Devansh Pillai',
      'Rohan Bhat', 'Arjun Menon', 'Sameer Qureshi', 'Harpreet Gill', 'Nikhil Joshi', 'Farhan Ali'],
  },
  {
    id: 'blr', name: 'Bengaluru Blaze', short: 'BLR',
    players: ['Advik Reddy', 'Yash Chauhan', 'Reyansh Iyer', 'Tanmay Desai', 'Kunal Verma',
      'Pranav Hegde', 'Zaid Khan', 'Manav Sinha', 'Gurnoor Sandhu', 'Siddharth Das', 'Lokesh Murthy'],
  },
];
export const BOWLERS_FROM = 6;
export const VENUE = 'Marine Lines Arena, Mumbai';
export const teamById = (id: string) => TEAMS.find((t) => t.id === id)!;
