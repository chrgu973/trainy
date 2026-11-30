// Level data.
// Map legend:
//   .  grass            #  rock          T  tree         ~  water (bridges only)
//   c  coin on grass    A  start station B  goal station
//   Fixed (locked) track:  -  straight E-W   |  straight N-S   +  crossing
//                          1  curve N-E  2  curve E-S  3  curve S-W  4  curve W-N
// start: direction the train leaves the start station (N/E/S/W)
// goal:  side of the goal station the train must come in from (N/E/S/W)
// inv:   pieces the player may place
const LEVELS = [
  {
    name: 'Första resan',
    tip: 'Klicka på rutorna för att lägga raka spår. Tryck sedan på Kör!',
    map: [
      '......',
      'A.c.cB',
      '......',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 4, curve: 0, cross: 0 },
  },
  {
    name: 'Runt hörnet',
    tip: 'Kurvor svänger tåget. Klicka på en lagd bit för att vrida den.',
    map: [
      'A..c..',
      '####..',
      '....c.',
      '.....B',
    ],
    start: 'E', goal: 'N',
    inv: { straight: 4, curve: 3, cross: 0 },
  },
  {
    name: 'Slalom',
    tip: 'Träd och stenar står i vägen. Hitta en väg runt dem.',
    map: [
      '..T....',
      'A..T.c.',
      '..T..T.',
      'c...T..',
      '###...B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 4, curve: 12, cross: 0 },
  },
  {
    name: 'Över bron',
    tip: 'På vatten kan du bara bygga raka broar.',
    map: [
      '...~...',
      'A..~..B',
      '.c.~.c.',
      '...~...',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 3, curve: 4, cross: 0 },
  },
  {
    name: 'Färdiga spår',
    tip: 'Grå spår är låsta. Använd dem för att spara bitar.',
    map: [
      '..c.....',
      'A-..#...',
      '....#.c.',
      '.---#...',
      '.......B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 6, curve: 4, cross: 0 },
  },
  {
    name: 'Korsningen',
    tip: 'Tåget åker rakt igenom en korsning. Kan du köra över samma ruta två gånger?',
    map: [
      '#....',
      '#.c.c',
      'A-+..',
      '##|##',
      '##B##',
    ],
    start: 'E', goal: 'N',
    inv: { straight: 2, curve: 3, cross: 0 },
  },
  {
    name: 'Inga kurvor kvar',
    tip: 'Du har inga kurvor alls. Bygg en egen korsning!',
    map: [
      'T.2.3',
      '..c.c',
      'A...4',
      '##.##',
      'T#B#T',
    ],
    start: 'E', goal: 'N',
    inv: { straight: 6, curve: 0, cross: 1 },
  },
  {
    name: 'Sjön',
    tip: 'Ta dig över sjön. Broarna kostar raka bitar.',
    map: [
      '........',
      'A..~~...',
      '...~~.c.',
      '.c.~~...',
      '...~~...',
      '.......B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 6, curve: 6, cross: 0 },
  },
  {
    name: 'Skogen',
    tip: 'Smala stigar mellan träden.',
    map: [
      '.T...T...',
      'A..T...c.',
      '.T..T..T.',
      '..c.T....',
      'T...TT..T',
      '..T.....B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 11, curve: 10, cross: 0 },
  },
  {
    name: 'Snurran',
    tip: 'Ibland måste tåget åka en extra runda.',
    map: [
      '#.....#',
      '...c...',
      'A-.+.-B',
      '...c...',
      '#.....#',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 2, curve: 6, cross: 0 },
  },
  {
    name: 'Långa vägen',
    tip: 'En lång resa. Kanske behövs en korsning?',
    map: [
      'A....#..',
      '###..#c.',
      '.c#.....',
      '....~~..',
      '........',
      '####...B',
    ],
    start: 'E', goal: 'W',
    inv: { straight: 13, curve: 12, cross: 1 },
  },
  {
    name: 'Mästarbanan',
    tip: 'Allt du lärt dig behövs nu. Varje bit räknas!',
    map: [
      '..T.....',
      '.c..#.c.',
      'A...~...',
      '.#..~.#.',
      '....~...',
      'B..#....',
    ],
    start: 'E', goal: 'E',
    inv: { straight: 6, curve: 10, cross: 1 },
  },
];

if (typeof module !== 'undefined') module.exports = LEVELS;
