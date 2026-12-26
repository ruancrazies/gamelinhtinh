/**
 * What people say when work comes up (`packages/shared/src/quests/wording.ts`). Every occasion has lines of its own here;
 * the server may add more that a language model wrote (`apps/server/src/writer.ts`). Rules choose the goal, the reward and
 * the directions, a line only says why: names and numbers are filled into `{...}`, and `lineProblem` turns down any line
 * that brings its own.
 */
import { ITEMS, MONSTERS } from '../gameData.ts';
import { GANGS, TRAVELLERS } from '../livingWorld/cast.ts';
import { hashSeed } from '../livingWorld/npcBrain.ts';
import { SeededRNG } from '../rng.ts';
import { TOWNS } from '../worldTowns.ts';

export interface Occasion {
  /** What has to be said, for whoever writes more lines. */
  readonly about: string;
  /** Which kind of thing it is about: lines are then written for each one separately. */
  readonly subject: 'monster' | 'item' | null;
  readonly lines: readonly [string, ...string[]];
}

export const OCCASIONS = {
  'giver.deaths': { about: 'Người quản sự nhờ diệt quái, vì quái vừa giết nhiều người đi đường trong hai ngày qua.', subject: 'monster', lines: ['Hai ngày qua đã có {deaths} người gục vì {monster} ở {region}.'] },
  'giver.overrun': { about: 'Người quản sự nhờ diệt quái, vì vùng đó lâu không ai săn nên quái tràn ra.', subject: 'monster', lines: ['{region} vắng người săn đã lâu, {monster} đang tràn ra khắp nơi.'] },
  'giver.idle': { about: 'Người quản sự nhờ diệt quái, vì gần đây chưa ai dọn chúng và chúng lấn dần tới đường đi.', subject: 'monster', lines: ['Lâu rồi không ai dọn {monster} quanh đây, chúng đang lấn dần tới đường đi.'] },
  'giver.still': { about: 'Người quản sự nhờ diệt quái. Đã có người săn, nhưng vẫn còn quái quanh đây.', subject: 'monster', lines: ['{monster} vẫn còn quanh quẩn gần {place}.'] },
  'giver.empty': { about: 'Người quản sự nhờ mang nguyên liệu về, vì kho sắp cạn. Phải cho biết quái nào mang thứ đó.', subject: 'item', lines: ['Kho sắp cạn {item}. {monster} hay mang thứ này.'] },
  'giver.short': { about: 'Người quản sự nhờ mang thêm nguyên liệu về kho. Phải cho biết quái nào mang thứ đó.', subject: 'item', lines: ['Kho đang cần thêm {item}. {monster} hay mang thứ này.'] },
  'folk.hunt': { about: 'Một người dân thường nhờ dẹp bớt quái, vì chuyện riêng của gia đình họ.', subject: 'monster', lines: ['Người nhà tôi suýt mất mạng vì {monster}. Bạn dẹp bớt chúng giúp tôi với!', 'Đêm nào tôi cũng nghe tiếng {monster}, cả nhà không ai ngủ được.'] },
  'folk.gather': {
    about: 'Một người dân thường nhờ kiếm nguyên liệu cho việc riêng. Phải cho biết quái nào mang thứ đó.',
    subject: 'item',
    lines: ['Tôi đang cần {item} mà không dám ra khỏi thành. {monster} hay mang thứ này.', 'Con tôi ốm, thầy thuốc bảo phải có {item}. Nghe nói {monster} hay mang thứ này.'],
  },
  'folk.letter': { about: 'Một người dân nhờ đưa một lá thư cho người quen ở thị trấn khác.', subject: null, lines: ['Bạn hay đi đây đi đó phải không? Cầm giúp tôi lá thư này cho người nhà.'] },
  'folk.smalltalk': { about: 'Một người dân nói vài lời bâng quơ khi được bắt chuyện, không nhờ vả gì.', subject: null, lines: ['Hôm nay yên ả quá, mong cứ thế này mãi.', 'Ra khỏi thành nhớ cẩn thận, trời tối là quái đông hơn đấy.'] },
  'hunt.streak': { about: 'Lời kể, gọi người chơi là "bạn": vừa hạ mấy con liền thì nhận ra bầy quái còn đông.', subject: 'monster', lines: ['Bầy {monster} này đông hơn bạn tưởng, dấu chân còn tỏa ra khắp nơi.'] },
  'defeat.debt': { about: 'Lời kể, gọi người chơi là "bạn": vừa bị quái đánh gục và muốn phục thù.', subject: 'monster', lines: ['Bạn vừa gục dưới tay {monster}. Món nợ này phải đòi lại.'] },
  'trail.cart': { about: 'Lời kể, gọi người chơi là "bạn": đang đi ngoài đồng thì thấy vệt bánh xe mới rẽ khỏi đường.', subject: null, lines: ['Bạn thấy một vệt bánh xe rẽ khỏi đường, cỏ hai bên còn mới gãy.'] },
  'trail.smoke': { about: 'Lời kể, gọi người chơi là "bạn": đang đi ngoài đồng thì thấy cột khói ở nơi không có làng.', subject: null, lines: ['Bạn thấy một cột khói mảnh bốc lên từ nơi không có làng nào.'] },
  'trail.tracks': { about: 'Lời kể, gọi người chơi là "bạn": đang đi ngoài đồng thì gặp hàng dấu vết của quái dẫn về phía xa.', subject: 'monster', lines: ['Bạn giẫm phải một dấu chân {monster}, sâu và còn mới. Cả một hàng dấu chân kéo dài về phía xa.'] },
  'found.cart': { about: 'Lời kể: tới nơi thì thấy xe hàng bị lật, hàng đã mất, quanh xe có dấu vết của quái.', subject: 'monster', lines: ['Một chiếc xe hàng nằm lật, hàng hóa đã bị lấy sạch. Quanh xe có dấu chân {monster}.'] },
  'found.fire': { about: 'Lời kể: tới nơi thì thấy bếp lửa còn ấm, người cắm trại đã bỏ chạy, có dấu vết của quái.', subject: 'monster', lines: ['Một bếp lửa còn ấm. Ai đó đã cắm trại ở đây và bỏ chạy, để lại dấu chân {monster}.'] },
  'found.tracks': { about: 'Lời kể, gọi người chơi là "bạn": lần theo dấu vết thì tới một ổ quái, ghi lại vị trí để báo.', subject: 'monster', lines: ['Hàng dấu chân dẫn tới một ổ {monster}. Bạn ghi lại vị trí để báo cho mọi người.'] },
  'chest.map': { about: 'Lời kể: dưới đáy rương vừa mở có tấm bản đồ cũ đánh dấu một chỗ.', subject: null, lines: ['Dưới đáy rương có một tấm bản đồ rách, ai đó đã khoanh đỏ một chỗ.'] },
  'convoy.attacked': { about: 'Người quản sự gọi người tới cứu một đoàn xe đang bị cướp tấn công, rất gấp.', subject: null, lines: ['Đoàn xe của {who} đang bị {gang} tấn công, họ không cầm cự được lâu!'] },
  'convoy.escort': { about: 'Người quản sự nhờ đi cùng một đoàn xe cho tới khi họ tới nơi an toàn.', subject: null, lines: ['Đoàn xe của {who} đang trên đường tới {to}. Hãy đi cùng cho tới khi họ an toàn.'] },
  'convoy.news': { about: 'Người trong đoàn xe nhờ chạy trước báo tin rằng họ sắp tới.', subject: null, lines: ['Đoàn xe đi chậm lắm. Bạn chạy trước báo giúp là {who} sắp tới nhé.'] },
  'rescue.captive': { about: 'Người quản sự nhờ cứu một người đang bị băng cướp giam giữ. Nên khuyên rủ thêm người.', subject: null, lines: ['{who} bị {gang} bắt giữ. Hãy đánh tan bọn chúng trước khi quá muộn, nên rủ thêm người.'] },
  'camp.clear': { about: 'Người quản sự nhờ dẹp trại của một băng cướp gần đường. Nên khuyên rủ thêm người.', subject: null, lines: ['{gang} cắm trại gần đường {road}. Dẹp được chúng thì đường mới yên, nên rủ thêm người.'] },
} as const satisfies Readonly<Record<string, Occasion>>;

export type OccasionId = keyof typeof OCCASIONS;
export type Facts = Readonly<Record<string, string | number>>;

/** Lines beyond those above, by `lineKey`. */
export interface LineBook {
  linesFor(key: string): readonly string[];
  /** Called with the key of every line that was said. */
  said?(key: string): void;
}

export const lineKey = (id: OccasionId, subject?: string): string => (OCCASIONS[id].subject && subject ? `${id}|${subject}` : id);

/** The occasion a key belongs to, and what it is about; null when the key means nothing. */
export function readLineKey(key: string): { readonly id: OccasionId; readonly occasion: Occasion; readonly subject: string | null } | null {
  const [id, subject = null, ...rest] = key.split('|');
  if (rest.length > 0 || !Object.hasOwn(OCCASIONS, id)) return null;
  const occasion: Occasion = OCCASIONS[id as OccasionId];
  const known = occasion.subject === 'monster' ? MONSTERS.has(subject ?? '') : occasion.subject === 'item' ? ITEMS.has(subject ?? '') : subject === null;
  return known ? { id: id as OccasionId, occasion, subject } : null;
}

const HOLE = /\{(\w+)\}/g;
const holes = (line: string): string[] => [...line.matchAll(HOLE)].map((m) => m[1]).sort();

/** One of the lines for an occasion, with its facts. The same seed picks the same line. */
export function say(book: LineBook | undefined, id: OccasionId, facts: Facts, seed: number, subject?: string): string {
  const key = lineKey(id, subject);
  book?.said?.(key);
  const line = new SeededRNG(hashSeed(seed, 'line', id)).pick([...OCCASIONS[id].lines, ...(book?.linesFor(key) ?? [])]);
  return line.replace(HOLE, (_, name: string) => String(facts[name]));
}

// --------------------------------------------------------------------------- what others wrote

const LETTER = String.raw`[\p{L}\p{M}]`;
const wordPattern = (words: readonly string[]): RegExp =>
  new RegExp(`(?<!${LETTER})(?:${words.map((w) => w.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?!${LETTER})`, 'iu');

/** A rule sets these, so no line may speak of them; and players are never "ngươi" here. */
const PROMISES = wordPattern(['exp', 'kinh nghiệm', 'vàng', 'xu', 'tiền', 'thưởng', 'trả công', 'hậu tạ', 'uy tín', 'tìm ở', 'cách chừng', 'phía bắc', 'phía nam', 'phía đông', 'phía tây', 'phím', 'quest', 'npc', 'level', 'ngươi']);
const PLAIN = /^[\p{Script=Latin}\p{M}\s.,;:!?…"“”'‘’–-]+$/u;

/** Monsters and goods whose name is not an everyday word. */
const isName = (n: string): boolean => n.includes(' ') || n.length > 5;
const placeName = (label: string): string => label.replace(/ \(.*\)$/, '').replace(/^Thị trấn /, '');
const PEOPLE_AND_PLACES = [...TRAVELLERS.flatMap((t) => [t.name, t.name.split(' ').at(-1)!]), ...GANGS.flatMap((g) => [g.name, g.boss]), 'Hub City', ...TOWNS.map((t) => placeName(t.label))];
const creatures = new Map([...MONSTERS.values()].map((m) => [m.id, m.nameVi]));
const goods = new Map([...ITEMS.values()].map((i) => [i.id, i.name]));
const everyName = [...new Set([...[...creatures.values(), ...goods.values()].filter(isName), ...PEOPLE_AND_PLACES])];

/** What is wrong with a piece of prose, or null. `allowed` are the names it may use. */
export function proseProblem(text: string, length: readonly [number, number], allowed: readonly string[] = []): string | null {
  if (text !== text.normalize('NFC').trim() || /\s{2}|\n/.test(text)) return 'có khoảng trắng thừa';
  if (text.length < length[0] || text.length > length[1]) return `phải dài ${length[0]} đến ${length[1]} ký tự`;
  if (/\p{N}/u.test(text)) return 'có con số';
  if (!PLAIN.test(text)) return 'có ký tự lạ';
  const promise = PROMISES.exec(text);
  if (promise) return `nhắc tới "${promise[0]}"`;
  // A longer allowed name may contain a shorter one that is not.
  const rest = allowed.length > 0 ? text.replace(new RegExp(wordPattern(allowed).source, 'giu'), ' ') : text;
  const lower = rest.toLowerCase();
  const stranger = everyName.find((n) => lower.includes(n.toLowerCase()) && wordPattern([n]).test(rest));
  if (stranger) return `nhắc tới "${stranger}"`;
  // A capital inside a sentence is somebody or somewhere nobody has heard of.
  const invented = /(?<=[\p{L}\p{M},;–-]\s)\p{Lu}[\p{L}\p{M}]*/u.exec(allowed.length > 0 ? text.replace(new RegExp(wordPattern(allowed).source, 'giu'), 'ai') : text);
  return invented ? `có tên riêng "${invented[0]}"` : null;
}

export const LINE_LENGTH = [15, 200] as const;
const AWKWARD_GANG = /(?:lũ|bọn|đám|bầy|băng|hội|tên)\s+\{gang\}/iu;

/** Why a line cannot be used for an occasion; null when it can. */
export function lineProblem(id: OccasionId, line: string): string | null {
  const wanted = holes(OCCASIONS[id].lines[0]).join();
  if (holes(line).join() !== wanted) return `phải có đúng các chỗ trống: ${wanted || 'không có'}`;
  // Gangs are called "Băng …" or "Hội …" already.
  if (AWKWARD_GANG.test(line)) return 'thừa từ trước tên băng cướp';
  return proseProblem(line.replace(HOLE, 'ai'), LINE_LENGTH);
}

export const monsterName = (id: string): string => creatures.get(id) ?? id;
export const itemName = (id: string): string => goods.get(id) ?? id;
