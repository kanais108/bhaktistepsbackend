/**
 * Curated references and existing Sanskrit transliteration only.
 * English translations are read on the publisher-authorized Vedabase page,
 * never generated, paraphrased, scraped, or cached by Bhakti Steps.
 */
export const DAILY_VERSE_CATALOG = [
  {
    "path": "2/47",
    "sanskrit": "karmaṇy evādhikāras te\nmā phaleṣu kadācana\nmā karma-phala-hetur bhūr\nmā te saṅgo ’stv akarmaṇi"
  },
  {
    "path": "2/48",
    "sanskrit": "yoga-sthaḥ kuru karmāṇi\nsaṅgaṁ tyaktvā dhanañjaya\nsiddhy-asiddhyoḥ samo bhūtvā\nsamatvaṁ yoga ucyate"
  },
  {
    "path": "4/7",
    "sanskrit": "yadā yadā hi dharmasya\nglānir bhavati bhārata\nabhyutthānam adharmasya\ntadātmānaṁ sṛjāmy aham"
  },
  {
    "path": "4/8",
    "sanskrit": "paritrāṇāya sādhūnāṁ\nvināśāya ca duṣkṛtām\ndharma-saṁsthāpanārthāya\nsambhavāmi yuge yuge"
  },
  {
    "path": "4/34",
    "sanskrit": "tad viddhi praṇipātena\nparipraśnena sevayā\nupadekṣyanti te jñānaṁ\njñāninas tattva-darśinaḥ"
  },
  {
    "path": "6/26",
    "sanskrit": "yato yato niścalati\nmanaś cañcalam asthiram\ntatas tato niyamyaitad\nātmany eva vaśaṁ nayet"
  },
  {
    "path": "7/7",
    "sanskrit": "mattaḥ parataraṁ nānyat\nkiñcid asti dhanañjaya\nmayi sarvam idaṁ protaṁ\nsūtre maṇi-gaṇā iva"
  },
  {
    "path": "9/22",
    "sanskrit": "ananyāś cintayanto māṁ\nye janāḥ paryupāsate\nteṣāṁ nityābhiyuktānāṁ\nyoga-kṣemaṁ vahāmy aham"
  },
  {
    "path": "9/26",
    "sanskrit": "patraṁ puṣpaṁ phalaṁ toyaṁ\nyo me bhaktyā prayacchati\ntad ahaṁ bhakty-upahṛtam\naśnāmi prayatātmanaḥ"
  },
  {
    "path": "9/27",
    "sanskrit": "yat karoṣi yad aśnāsi\nyaj juhoṣi dadāsi yat\nyat tapasyasi kaunteya\ntat kuruṣva mad-arpaṇam"
  },
  {
    "path": "9/34",
    "sanskrit": "man-manā bhava mad-bhakto\nmad-yājī māṁ namaskuru\nmām evaiṣyasi yuktvaivam\nātmānaṁ mat-parāyaṇaḥ"
  },
  {
    "path": "10/8",
    "sanskrit": "ahaṁ sarvasya prabhavo\nmattaḥ sarvaṁ pravartate\niti matvā bhajante māṁ\nbudhā bhāva-samanvitāḥ"
  },
  {
    "path": "10/9",
    "sanskrit": "mac-cittā mad-gata-prāṇā\nbodhayantaḥ parasparam\nkathayantaś ca māṁ nityaṁ\ntuṣyanti ca ramanti ca"
  },
  {
    "path": "12/8",
    "sanskrit": "mayy eva mana ādhatsva\nmayi buddhiṁ niveśaya\nnivasiṣyasi mayy eva\nata ūrdhvaṁ na saṁśayaḥ"
  },
  {
    "path": "18/65",
    "sanskrit": "man-manā bhava mad-bhakto\nmad-yājī māṁ namaskuru\nmām evaiṣyasi satyaṁ te\npratijāne priyo ’si me"
  },
  {
    "path": "18/66",
    "sanskrit": "sarva-dharmān parityajya\nmām ekaṁ śaraṇaṁ vraja\nahaṁ tvāṁ sarva-pāpebhyo\nmokṣayiṣyāmi mā śucaḥ"
  }
] as const;

const epoch = Date.UTC(2026, 0, 1);
const dayMs = 86_400_000;

/** Select one verse per civil date, preserving the previous 16-day rotation. */
export function dailyVerseForDate(day?: unknown, now = new Date()) {
  const key = day === undefined ? now.toISOString().slice(0, 10) : day;
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    throw new RangeError('Use a valid YYYY-MM-DD date');
  }
  const timestamp = Date.parse(key + 'T00:00:00.000Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== key) {
    throw new RangeError('Use a valid YYYY-MM-DD date');
  }
  const days = (timestamp - epoch) / dayMs;
  const index = ((days % DAILY_VERSE_CATALOG.length) + DAILY_VERSE_CATALOG.length) % DAILY_VERSE_CATALOG.length;
  const verse = DAILY_VERSE_CATALOG[index];
  return {
    day: key,
    reference: 'Bhagavad-gita ' + verse.path.replace('/', '.'),
    sanskrit: verse.sanskrit,
    source: 'Vedabase',
    translationUrl: 'https://vedabase.io/en/library/bg/' + verse.path + '/',
  };
}
