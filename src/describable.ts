import type { FoundImage } from './pixabay.ts';

/** Matches any of the given words as a whole word. Entries may be patterns. */
function anyWord(words: string): RegExp {
  const options = words.trim().split(/\s+/).join('|');
  // Unlike \b, this treats the last letter of "café" as a letter.
  return new RegExp(`(?<!\\p{L})(?:${options})(?!\\p{L})`, 'iu');
}

const SOMEONE = anyWord(`
  man men woman women boys? girls? child children kids? baby toddlers? person people
  family families couple friends? mother father mom dad parents? sons? daughters?
  brothers? sisters? siblings grand(?:mother|father|parents?|child|children|son|daughter)
  teachers? students? pupils? farmers? mechanics? vendors? sellers? baristas? chefs? cooks?
  waiters? waitress shoppers customers passengers? commuters? travell?ers? tourists? hikers?
  pedestrians? cyclists? workers? engineers? craftsman gardeners? artists? musicians?
  doctors? nurses? patients? hairdressers? barbers? clients? visitors? dancers? performers?
  guitarists? violinists? painters? builders? players? fisherm[ae]n
  crowds? team group robots? cats? kittens? dogs? pupp(?:y|ies) horses? cows? cattle goats?
  sheep bears? rabbits? fox(?:es)? monkeys?
`);

const ACTION = anyWord(`
  walk(?:s|ing)? run(?:s|ning)? play(?:s|ing)? bak(?:es?|ing) cook(?:ing|s)? prepar(?:es?|ing)
  eat(?:s|ing)? drink(?:s|ing)? shar(?:es?|ing) shop(?:s|ping) brows(?:es?|ing) buy(?:s|ing)?
  sell(?:s|ing)? repair(?:s|ing) fix(?:es|ing)? work(?:s|ing) read(?:s|ing)? writ(?:es?|ing)
  teach(?:es|ing) learn(?:s|ing) stud(?:y|ies|ying) talk(?:s|ing)? chat(?:s|ting)?
  laugh(?:s|ing)? danc(?:es?|ing) sing(?:s|ing)? rid(?:es?|ing) cycl(?:es?|ing) wait(?:s|ing)?
  sit(?:s|ting)? rest(?:s|ing) stand(?:s|ing)? hold(?:s|ing)? carr(?:y|ies|ying) push(?:es|ing)?
  pull(?:s|ing)? guid(?:es?|ing) feed(?:s|ing)? relax(?:es|ing)? enjoy(?:s|ing)?
  celebrat(?:es?|ing) gather(?:s|ing)? blow(?:s|ing)? climb(?:s|ing)? swing(?:s|ing) jump(?:s|ing)?
  splash(?:es|ing) chas(?:es?|ing) fish(?:es|ing) swim(?:s|ming)? paint(?:s|ing) draw(?:s|ing)
  knit(?:s|ting)? pour(?:s|ing)? serv(?:es?|ing) hug(?:s|ging)? explor(?:es?|ing) travels
  cross(?:es|ing)? rush(?:es|ing)? help(?:s|ing)? inspect(?:s|ing)? watch(?:es|ing) camp(?:s|ing)?
  perform(?:s|ing) kick(?:s|ing)? throw(?:s|ing)? examin(?:es|ing) cut(?:s|ting) hik(?:es?|ing)
  planting watering digging sledding skat(?:es|ing) skiing admir(?:es?|ing) listen(?:s|ing)?
  load(?:s|ing) hail(?:s|ing) look(?:s|ing) clean(?:s|ing) wash(?:es|ing) build(?:s)? crawl(?:s|ing)?
`);

const PLACE = anyWord(`
  kitchen street city town village market stall park beach coast station platform airport terminal
  caf[eé]s? restaurant shop store bakery workshop garage classroom school library office garden
  meadow field farm barn forest woodland river lake sea waterfront mountains? home house room
  table playground train tram bus bridge road path trail sidewalk alley square campsite campfire
  tent desert canyon snow snowy snowfall rain rainy studio yard pool boat outdoors indoors
  birthday party museum gallery zoo hospital clinic salon barbershop supermarket stage stadium
  construction pier dock harbou?r rink hills? slope
`);

// Icons, bare objects, portraits and staged concepts: nothing happens in them.
const NOT_A_SCENE = anyWord(`
  isolated silhouettes? silhouetted icons? logo symbols? symboliz(?:es|ing) concepts? background
  backdrop transparent pattern seamless text typography banner infographic avatars? clipart cutout
  minimal minimalist abstract close-?ups? portraits? 3d figurines? miniature figures? dolls? toys?
  collage composite template stickers?
`);

const UNPLEASANT = anyWord(`
  surreal surrealism surrealist horror creepy scary monsters? zombies? skulls? blood gore corpse
  weapons? guns? rifles? soldiers? war death dead protest smoking cigarettes? bikini lingerie nude
  sexy sensual jesus crucifixion
`);

type Judged = Pick<FoundImage, 'type' | 'isAiGenerated' | 'description' | 'tags'>;

/**
 * Whether there is something to talk about for half a minute: someone does
 * something somewhere.
 *
 * Descriptions are missing from the documentation of Pixabay and may go away,
 * so tags take their place when there is none.
 */
export function isDescribable(image: Judged): boolean {
  // Drawings by hand on Pixabay are mostly outlines, silhouettes and flat
  // figures with hardly any detail. Generated ones are full scenes.
  if (image.type === 'illustration' && !image.isAiGenerated) return false;

  const tags = image.tags.join(', ');
  const text = image.description || tags;

  return (
    [SOMEONE, ACTION, PLACE].every((pattern) => pattern.test(text)) &&
    !NOT_A_SCENE.test(text) &&
    !UNPLEASANT.test(`${text}, ${tags}`)
  );
}
