import { parsePath } from './svgpath.js';

export const FONTES = [
  'EMSAllure', 'EMSBird', 'EMSBirdSwashCaps', 'EMSDecorousScript', 'EMSDelight',
  'EMSDelightSwashCaps', 'EMSInvite', 'EMSLittlePrincess', 'EMSMistyNight', 'EMSSociety',
  'ReliefSingleLineSVG-Regular',
  'EMSBrush', 'EMSCapitol', 'EMSCasualHand', 'EMSElfin', 'EMSFelix', 'EMSHerculean', 'EMSLeague',
  'EMSNeato', 'EMSNixish', 'EMSNixishItalic', 'EMSOsmotron', 'EMSPancakes', 'EMSPepita', 'EMSQwandry',
  'EMSReadability', 'EMSReadabilityItalic', 'EMSSpaceRocks', 'EMSSwiss', 'EMSTech',
  'HersheyGothEnglish', 'HersheyGothGerman', 'HersheyGothItalian', 'HersheySans1', 'HersheySansMed',
  'HersheyScript1', 'HersheyScriptMed', 'HersheySerifBold', 'HersheySerifBoldItalic', 'HersheySerifMed',
  'HersheySerifMedItalic', 'MistralSingleLine', 'TwinSans',
  // Esqueletizadas de fontes OFL (scripts/tracar-fonte.py)
  'TracoAlexBrush', 'TracoAllura', 'TracoAmaticSC', 'TracoAnnieUseYourTelescope', 'TracoArchitectsDaughter', 'TracoArizonia',
  'TracoBadScript', 'TracoBeauRivage', 'TracoBilbo', 'TracoBirthstone', 'TracoBonheurRoyale', 'TracoCaramel',
  'TracoCarattere', 'TracoCaveat', 'TracoCedarville', 'TracoCharm', 'TracoCaligrafia24', 'TracoComforter',
  'TracoCaligrafia01', 'TracoCaligrafia02', 'TracoCorinthia', 'TracoCaligrafia03', 'TracoCoveredByYourGrace', 'TracoCaligrafia04',
  'TracoDawningofaNewDay', 'TracoDeliciousHandrawn', 'TracoCaligrafia25', 'TracoEphesis', 'TracoCaligrafia05', 'TracoExplora',
  'TracoFestive', 'TracoCaligrafia26', 'TracoFuggles', 'TracoGiveYouGlory', 'TracoGloriaHallelujah', 'TracoCaligrafia06',
  'TracoGreatVibes', 'TracoGwendolyn', 'TracoCaligrafia07', 'TracoCaligrafia08', 'TracoHurricane', 'TracoImperialScript',
  'TracoIndieFlower', 'TracoIngridDarling', 'TracoInspiration', 'TracoIslandMoments', 'TracoItalianno', 'TracoCaligrafia09',
  'TracoKalam', 'TracoCaligrafia10', 'TracoKristi', 'TracoLaBelleAurore', 'TracoLavishlyYours', 'TracoLeagueScript',
  'TracoLicorice', 'TracoLoveLight', 'TracoLovedbytheKing', 'TracoLoversQuarrel', 'TracoLuxuriousScript', 'TracoMansalva',
  'TracoCaligrafia11', 'TracoMeaCulpa', 'TracoCaligrafia12', 'TracoMoonDance', 'TracoCaligrafia14', 'TracoCaligrafia15',
  'TracoCaligrafia17', 'TracoNorican', 'TracoNothingYouCouldDo', 'TracoOoohBaby', 'TracoOvertheRainbow', 'TracoPangolin',
  'TracoCaligrafia27', 'TracoPassionsConflict', 'TracoPatrickHand', 'TracoCaligrafia18', 'TracoPinyonScript', 'TracoPlayball',
  'TracoPlaywriteAR', 'TracoPlaywriteAT', 'TracoPlaywriteAUNSW', 'TracoPlaywriteAUQLD', 'TracoPlaywriteAUSA', 'TracoPlaywriteAUTAS',
  'TracoPlaywriteAUVIC', 'TracoPlaywriteBEVLG', 'TracoPlaywriteBEWAL', 'TracoPlaywriteBR', 'TracoPlaywriteCA', 'TracoPlaywriteCL',
  'TracoPlaywriteCO', 'TracoPlaywriteCU', 'TracoPlaywriteCZ', 'TracoPlaywriteDEGrund', 'TracoPlaywriteDELA', 'TracoPlaywriteDESAS',
  'TracoPlaywriteDEVA', 'TracoPlaywriteDKLoopet', 'TracoPlaywriteDKUloopet', 'TracoPlaywriteES', 'TracoPlaywriteESDeco', 'TracoPlaywriteFRModerne',
  'TracoPlaywriteFRTrad', 'TracoPlaywriteGBJ', 'TracoPlaywriteGBS', 'TracoPlaywriteHR', 'TracoPlaywriteHRLijeva', 'TracoPlaywriteHU',
  'TracoPlaywriteID', 'TracoPlaywriteIE', 'TracoPlaywriteIN', 'TracoPlaywriteIS', 'TracoPlaywriteITModerna', 'TracoPlaywriteITTrad',
  'TracoPlaywriteMX', 'TracoPlaywriteNGModern', 'TracoPlaywriteNL', 'TracoPlaywriteNO', 'TracoPlaywriteNZ', 'TracoPlaywriteNZBasic',
  'TracoPlaywritePE', 'TracoPlaywritePL', 'TracoPlaywritePT', 'TracoPlaywriteRO', 'TracoPlaywriteSK', 'TracoPlaywriteTZ',
  'TracoPlaywriteUSModern', 'TracoPlaywriteUSTrad', 'TracoPlaywriteVN', 'TracoPlaywriteZA', 'TracoPoiretOne', 'TracoPuppiesPlay',
  'TracoQwigley', 'TracoReenieBeanie', 'TracoCaligrafia19', 'TracoRuthie', 'TracoSendFlowers', 'TracoCaligrafia20',
  'TracoShadowsIntoLight', 'TracoCaligrafia21', 'TracoSquarePeg', 'TracoCaligrafia28', 'TracoStyleScript', 'TracoSueEllenFrancisco',
  'TracoSwankyandMooMoo', 'TracoTangerine', 'TracoTapestry', 'TracoTheGirlNextDoor', 'TracoTheNautigal', 'TracoUpdock',
  'TracoVibur', 'TracoVujahdayScript', 'TracoWaitingfortheSunrise', 'TracoWaterfall', 'TracoWhisper', 'TracoWindSong',
  'TracoCaligrafia29', 'TracoZeyada',
  'TracoCaligrafia23', 'TracoCaligrafia22', 'TracoCaligrafia13', 'TracoCaligrafia16', 'TracoSeaweedScript',
];

// Fontes cursivas em que "minimum" liga em 3 traços (1 corpo + 2 pingos).
export const CURSIVAS = ['EMSAllure', 'EMSBrush', 'EMSCapitol', 'EMSDecorousScript', 'EMSLeague', 'EMSSociety', 'EMSSwiss', 'MistralSingleLine'];

// Fontes sem acentos (só maiúsculas ASCII).
export const SEM_ACENTOS = ['EMSSpaceRocks'];

const ENTIDADES = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'" };

// Decodifica entidades numéricas e nomeadas numa única passada.
function decodifica(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|lt|gt|apos);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return String.fromCodePoint(n);
    }
    return ENTIDADES[e.toLowerCase()];
  });
}

// Lê uma fonte SVG (SVG Font) com regex. Não inverte y: já é para cima.
export function parseFonte(svgText, nome) {
  const upm = Number(svgText.match(/units-per-em="([\d.]+)"/)?.[1]);
  const ascent = Number(svgText.match(/\sascent="(-?[\d.]+)"/)?.[1] ?? 800);
  const descent = Number(svgText.match(/\sdescent="(-?[\d.]+)"/)?.[1] ?? -200);
  const tagFonte = svgText.match(/<font\s[^>]*?horiz-adv-x="([\d.]+)"/);
  const advPadrao = tagFonte ? Number(tagFonte[1]) : upm / 2;

  const glifos = {};
  for (const [, attrs] of svgText.matchAll(/<glyph\b([^>]*?)\/?>/gs)) {
    const u = attrs.match(/\sunicode="([^"]*)"/);
    if (!u || u[1] === '') continue;
    const ch = decodifica(u[1]);
    if (Object.hasOwn(glifos, ch)) continue;
    const a = attrs.match(/\shoriz-adv-x="([\d.]+)"/);
    const d = attrs.match(/\sd="([^"]*)"/);
    glifos[ch] = {
      adv: a ? Number(a[1]) : advPadrao,
      tracos: d ? parsePath(d[1]) : [],
    };
  }
  return { nome, upm, ascent, descent, advPadrao, glifos };
}
