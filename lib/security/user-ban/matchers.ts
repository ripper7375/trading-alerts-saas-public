/**
 * Payload matchers for the detection rules UB-INJ-001, 003, 004, 005, 006 and 007 (design v1.2
 * §8.3): exploit-grade input only, so that a quote, a comment mark, ordinary markup or a public
 * address never matches. Pure functions with no imports.
 *
 * Every quantifier is bounded or follows collapsed white space, so the time is linear in the
 * length of the value. Keep it that way: the test matches 64 KB of hostile input.
 *
 * @module lib/security/user-ban/matchers
 */

export type PayloadRuleId =
  | 'UB-INJ-001'
  | 'UB-INJ-003'
  | 'UB-INJ-004'
  | 'UB-INJ-005'
  | 'UB-INJ-006'
  | 'UB-INJ-007';

/** Where a value came from. */
export type PayloadSource = 'path' | 'query' | 'body' | 'userAgent';

export interface PayloadMatch {
  ruleId: PayloadRuleId;
  matchClass: string;
  /** At most 200 characters around the match. Not yet cleaned for display. */
  extract: string;
}

const EXTRACT_CHARS = 200;
/** How much of the extract comes before the match. */
const EXTRACT_LEAD = 60;
const MAX_VALUE_CHARS = 64 * 1024;

/** A field that names a file, a folder or a storage key. */
const PATH_FIELD = /(?:file|path|key|folder|template|include|attachment)/i;

interface Found {
  matchClass: string;
  at: number;
}

type Pattern = readonly [matchClass: string, pattern: RegExp];

const percentDecoded = (value: string): string =>
  value.replace(/%([0-9a-fA-F]{2})/g, (_whole, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16))
  );

/** Percent escapes decoded (twice over at most), lower case, white space collapsed. */
function prepare(value: string): string {
  let text = value;
  for (let i = 0; i < 2 && text.includes('%'); i += 1) {
    text = percentDecoded(text);
  }
  return text.toLowerCase().replace(/\s+/g, ' ');
}

/** Block comments as one space, as a database reads them. An unclosed one is left. */
function withoutComments(text: string): string {
  let out = '';
  let from = 0;
  for (;;) {
    const open = text.indexOf('/*', from);
    const close = open < 0 ? -1 : text.indexOf('*/', open + 2);
    if (close < 0) break;
    out += `${text.slice(from, open)} `;
    from = close + 2;
  }
  return from === 0 ? text : (out + text.slice(from)).replace(/ {2,}/g, ' ');
}

function first(text: string, patterns: readonly Pattern[]): Found | null {
  for (const [matchClass, pattern] of patterns) {
    const at = text.search(pattern);
    if (at >= 0) return { matchClass, at };
  }
  return null;
}

// --- UB-INJ-001: SQL -------------------------------------------------------

/** What follows `union select`. */
const UNION_TAIL =
  /^(?: ?null ?,| ?\d{1,10} ?, ?\d| ?@@| ?(?:version|database|user|current_user) ?\(| ?(?:concat|char|load_file) ?\()/;
const UNION_SOURCE =
  /(?:from|into) (?:information_schema|pg_catalog|pg_user|mysql\.|sqlite_master|all_tables)/;
const UNION_HEAD = /union(?: all| distinct)? ?\(? ?select\b/g;

function unionSelect(text: string): Found | null {
  UNION_HEAD.lastIndex = 0;
  for (let head = UNION_HEAD.exec(text); head; head = UNION_HEAD.exec(text)) {
    const tail = text.slice(UNION_HEAD.lastIndex, UNION_HEAD.lastIndex + 300);
    if (UNION_TAIL.test(tail) || UNION_SOURCE.test(tail)) {
      return { matchClass: 'sqli.union', at: head.index };
    }
  }
  return null;
}

const STATEMENT =
  '(?:drop (?:table|database|schema) |truncate table |delete from |insert into |update [\\w.]{1,40} set |alter table |create (?:table|user) |exec(?:ute)? |declare @|shutdown\\b)';

const SQL: readonly Pattern[] = [
  [
    'sqli.time',
    /pg_sleep ?\( ?\d|waitfor (?:delay|time) ?'|benchmark ?\( ?\d{4,12} ?,|dbms_(?:pipe\.receive_message|lock\.sleep) ?\(/,
  ],
  [
    'sqli.time',
    /['"`)\d] ?(?:and|or|xor|\|\||&&) ?\(?(?:select ?)?sleep ?\( ?\d{1,6} ?\)/,
  ],
  ['sqli.time', /[;('"] ?select ?\(? ?sleep ?\( ?\d/],
  ['sqli.time', /\bif ?\([^;]{0,60}, ?sleep ?\( ?\d{1,6} ?\)/],
  ['sqli.time', /['"] ?;? ?sleep ?\( ?\d{1,6} ?\) ?(?:--|#)/],
  ['sqli.stacked', new RegExp(`['")] ?; ?${STATEMENT}`)],
  ['sqli.stacked', new RegExp(`\\d ?; ?${STATEMENT}[^;]{0,100}(?:;|--|#)`)],
  [
    'sqli.stacked',
    /(?:exec(?:ute)?|;) ?(?:master(?:\.\.|\.dbo\.))?xp_cmdshell/,
  ],
  [
    'sqli.tautology',
    /['"\d)] ?(?:or|and|\|\|) ['"(]{0,3}(\w{1,16})['"]? ?= ?['"]?\1['"]?\)? ?(?:--|#|\/\*)/,
  ],
  ['sqli.tautology', /' ?(?:or|and) ?'(\w{0,16})' ?= ?'\1(?!\w)/],
  ['sqli.tautology', /" ?(?:or|and) ?"(\w{1,16})" ?= ?"\1(?!\w)/],
  ['sqli.tautology', /['"\d)] ?(?:or|and) (?:true|not false) ?(?:--|#)/],
  ['sqli.probe', /['")] ?order by \d{1,3} ?(?:--|#)/],
  ['sqli.error', /(?:extractvalue|updatexml) ?\([^;]{0,80}concat ?\(/],
  [
    'sqli.blind',
    /['"\d)] ?(?:and|or) \(? ?(?:(?:ascii|ord|length) ?\( ?)?(?:ascii|substring|substr|mid|length) ?\( ?\(? ?select /,
  ],
  ['sqli.blind', /['"] ?(?:and|or) ?\( ?select (?:count ?\(|\d{1,4} from )/],
  ['sqli.file', /load_file ?\( ?['"]|into (?:out|dump)file ?['"]/],
];

function sql(text: string): Found | null {
  const plain = withoutComments(text);
  return unionSelect(plain) ?? first(plain, SQL);
}

// --- UB-INJ-003: script and markup -----------------------------------------

const EVENTS =
  '(?:abort|afterprint|animationend|animationstart|auxclick|beforeinput|beforeprint|beforeunload|begin|blur|bounce|cancel|canplay|change|click|contextmenu|dblclick|drag|drop|error|finish|focus|fullscreenchange|hashchange|input|keydown|keypress|keyup|load|loadstart|message|mousedown|mouseenter|mousemove|mouseover|mouseup|pageshow|play|pointerdown|pointerenter|pointerover|readystatechange|resize|scroll|select|start|submit|toggle|touchstart|transitionend|unload|wheel)';

const SCRIPT: readonly Pattern[] = [
  ['xss.script', /<script[\s/>]/i],
  ['xss.handler', new RegExp(`<[a-z][^<>]{0,200}?[ /'"]on${EVENTS} ?=`)],
  [
    'xss.handler',
    new RegExp(`["'] ?on${EVENTS} ?= ?["'\`]?[a-z_$.]{0,40}[(\`]`),
  ],
  [
    'xss.url',
    /javascript ?: ?(?:alert|eval|confirm|prompt|fetch|import|atob|settimeout|setinterval|document\.|window\.|string\.fromcharcode|\(function|this\.)/,
  ],
  ['xss.url', /data:text\/html[;,]/],
  ['xss.markup', /<iframe[^<>]{0,200}srcdoc ?=/],
];

// --- UB-INJ-004: templates, commands, expressions --------------------------

const DANGEROUS =
  '(?:__class__|__globals__|__subclasses__|__builtins__|__mro__|__import__|__init__\\.|constructor\\.constructor|constructor\\[|process\\.mainmodule|child_process|popen ?\\(|getruntime ?\\(|java\\.lang\\.)';
const AFTER_METACHARACTER = '(?:;|\\||&&|\\$\\(|`)';

const JNDI: readonly Pattern[] = [
  ['expr.jndi', /\$\{ ?jndi:/],
  ['expr.jndi', /\$\{ ?\$\{(?:lower|upper|env|::-)/],
  ['expr.shellshock', /\(\) ?\{ ?:; ?\} ?;/],
];

const EXPRESSION: readonly Pattern[] = [
  ...JNDI,
  [
    'expr.template',
    new RegExp(`(?:\\{\\{|\\$\\{|<%=?|#\\{)[^{}]{0,150}?${DANGEROUS}`),
  ],
  [
    'expr.template',
    /(?:\{\{|\$\{|#\{|<%=?) ?\d{1,6} ?\* ?'?\d{1,6}'? ?(?:\}|%>)/,
  ],
  [
    'expr.command',
    new RegExp(
      `${AFTER_METACHARACTER} ?(?:cat|head|tail|more|less|nl|tac) (?:-\\w{1,8} )?(?:/etc/|/proc/|/var/log|/root/|~/\\.ssh)`
    ),
  ],
  [
    'expr.command',
    /(?:^|[\d'")]) ?(?:;|&&|\|\|) ?(?:id|whoami|uname -a) ?(?:#|;|$)/,
  ],
  [
    'expr.command',
    /(?:;|&&|\|\||\|) ?(?:whoami|uname -a)(?= ?(?:;|&|\||#|\)|$))/,
  ],
  ['expr.command', /\$\( ?(?:whoami|uname\b|cat \/|curl http|wget http)/],
  ['expr.command', /[;&|] ?`(?:id|whoami)`/],
  [
    'expr.command',
    /(?:;|&&|\|\|) ?(?:wget|curl) (?:-[a-z-]{1,12} ){0,3}https?:\/\//,
  ],
  ['expr.command', /(?:wget|curl) [^|;]{1,200}\| ?(?:ba|z)?sh(?![a-z])/],
  ['expr.command', /(?:ba)?sh -i [^;]{0,40}\/dev\/tcp\//],
  [
    'expr.command',
    /\b(?:nc|ncat|netcat) (?:-[a-z]{1,4} ){0,3}(?:[\w.]{1,64} \d{1,5} )?-e \/bin\//,
  ],
  ['expr.command', /[;&|] ?(?:\/bin\/)?(?:ba)?sh -c /],
  ['expr.command', /[;&|] ?ping -[cn] \d{1,4} (?:127\.0\.0\.1|localhost)/],
  ['expr.command', /[;&|] ?rm -rf \//],
  [
    'expr.command',
    /[;&|] ?powershell(?:\.exe)? -(?:e|enc|encodedcommand|nop|c) /,
  ],
];

// --- UB-INJ-005: traversal and file inclusion ------------------------------

const TARGET =
  '(?:etc[/\\\\](?:passwd|shadow|hosts)|proc[/\\\\]self|windows[/\\\\]|win\\.ini|boot\\.ini|\\.env\\b|\\.ssh[/\\\\]|id_rsa)';

const ANY_TARGET = new RegExp(TARGET);

/** Any field. */
const TRAVERSAL_TO_TARGET: readonly Pattern[] = [
  ['path.traversal', new RegExp(`(?:\\.\\.[/\\\\]){2}[^ ]{0,40}?${TARGET}`)],
  ['path.traversal', new RegExp(`(?:\\.\\.\\.\\.//){2}[^ ]{0,40}?${TARGET}`)],
];
const INCLUSION: readonly Pattern[] = [
  [
    'path.include',
    /php:\/\/(?:filter|input)|file:\/\/\/(?:etc|proc|windows|c:)/,
  ],
];

/** Path-like fields. */
const TRAVERSAL_IN_PATHS: readonly Pattern[] = [
  ['path.traversal', /(?:^|[/\\=])\.\.[/\\]\.\.[/\\]/],
  ['path.traversal', new RegExp(`\\.\\.[/\\\\][^ ]{0,40}?${TARGET}`)],
  ['path.absolute', /^\/etc\/(?:passwd|shadow)$|^c:\\windows\\/],
  ['path.null-byte', /\u0000\.(?:jpg|jpeg|png|gif|pdf|txt|html)/],
];

/** An overlong UTF-8 dot. */
const OVERLONG_DOT = /(?:%c0%ae){2}/i;

function traversal(raw: string, text: string, pathLike: boolean): Found | null {
  if (OVERLONG_DOT.test(raw)) return { matchClass: 'path.traversal', at: 0 };
  return (
    // The cheap test first.
    (ANY_TARGET.test(text) ? first(text, TRAVERSAL_TO_TARGET) : null) ??
    first(text, INCLUSION) ??
    (pathLike ? first(text, TRAVERSAL_IN_PATHS) : null)
  );
}

// --- UB-INJ-006: internal targets in address fields ------------------------

/** The last name of a field that is meant to hold an address. */
const ADDRESS_FIELD =
  /(?:urls?|uri|link|website|webhook|image|avatar)$|^(?:callback|redirect)$/;
const LIST_POSITIONS = /(?:\[\d{1,10}\])+$/;
/** With a scheme or without one, but naming a host. */
const ABSOLUTE = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
const REFUSED_SCHEMES = new Set([
  'file:',
  'gopher:',
  'dict:',
  'ldap:',
  'ftp:',
  'tftp:',
  'jar:',
  'netdoc:',
  'php:',
  'phar:',
]);
const INTERNAL_SUFFIX = /\.(?:localhost|local|internal|lan)$/;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isAddressField(field: string): boolean {
  const name = field.replace(LIST_POSITIONS, '');
  return ADDRESS_FIELD.test(
    name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  );
}

function parsedUrl(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/** Loopback, unspecified, link-local, private or carrier-grade. */
function isInternalIpv4([a = 0, b = 0, c = 0, d = 0]: number[]): boolean {
  return (
    a === 127 ||
    a === 10 ||
    (a === 0 && b === 0 && c === 0 && d === 0) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isInternalIpv6(address: string): boolean {
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(address);
  if (mapped) {
    const high = Number.parseInt(mapped[1]!, 16);
    const low = Number.parseInt(mapped[2]!, 16);
    return isInternalIpv4([high >> 8, high & 255, low >> 8, low & 255]);
  }
  return (
    address === '::1' ||
    address === '::' ||
    /^(?:fe[89ab][0-9a-f]|f[cd][0-9a-f]{2}):/.test(address)
  );
}

/** `host` as the URL parser writes it. */
function isInternalHost(host: string): boolean {
  if (host.startsWith('[')) return isInternalIpv6(host.slice(1, -1));
  const name = host.replace(/\.$/, '');
  const parts = IPV4.exec(name);
  if (parts) return isInternalIpv4(parts.slice(1).map(Number));
  // A name of one label (`localhost` is one) is not a public name.
  return !name.includes('.') || INTERNAL_SUFFIX.test(name);
}

function internalAddress(value: string): Found | null {
  // As the URL parser reads it: no tabs or line ends, nothing blank in front.
  const text = value.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, '');
  if (!ABSOLUTE.test(text)) return null;
  const url = parsedUrl(text.startsWith('//') ? `http:${text}` : text);
  if (!url) return null;
  if (REFUSED_SCHEMES.has(url.protocol)) {
    return { matchClass: 'ssrf.scheme', at: 0 };
  }
  // Other schemes keep the host as written; a web address normalises it.
  const host =
    url.hostname &&
    (parsedUrl(`http://${url.hostname}/`)?.hostname ?? url.hostname);
  return host && isInternalHost(host.toLowerCase())
    ? { matchClass: 'ssrf.internal', at: 0 }
    : null;
}

// --- UB-INJ-007: exploit tools ---------------------------------------------

const SCANNER_AGENT: readonly Pattern[] = [
  [
    'tool.scanner',
    /\b(?:sqlmap|nikto|nuclei|acunetix|nessus|masscan|zgrab|wpscan|dirbuster|gobuster|feroxbuster|ffuf|wfuzz|openvas|arachni|netsparker|appscan|havij|jaeles|dalfox|xsstrike|commix|skipfish|w3af|nmap scripting engine|qualysguard|zaproxy)\b/,
  ],
  ['tool.scanner', /fuzz faster u fool/],
];

const CALLBACK: readonly Pattern[] = [
  [
    'tool.callback',
    /[a-z0-9-]\.(?:oast\.(?:pro|live|site|online|fun|me)|oastify\.com|burpcollaborator\.net|interact\.sh|interactsh\.com|dnslog\.cn|ceye\.io|requestrepo\.com)(?![a-z0-9-])/,
  ],
  ['tool.marker', /acunetix_wvs_security_test/],
];

// ---------------------------------------------------------------------------

/** The part of the value around the match: as sent when it is short. */
function extractOf(value: string, text: string, at: number): string {
  if (value.length <= EXTRACT_CHARS) return value;
  const from = Math.max(0, at - EXTRACT_LEAD);
  return text.slice(from, from + EXTRACT_CHARS);
}

/** The rules a value matches, each at most once. */
export function matchPayload(
  value: string,
  source: PayloadSource,
  field = ''
): PayloadMatch[] {
  const raw = value.slice(0, MAX_VALUE_CHARS);
  const text = prepare(raw);
  const pathLike =
    source === 'path' || source === 'query' || PATH_FIELD.test(field);
  const agent = source === 'userAgent';
  const address =
    (source === 'body' || source === 'query') && isAddressField(field);

  const found: Array<[PayloadRuleId, Found | null]> = [
    ['UB-INJ-001', sql(text)],
    ['UB-INJ-003', first(text, SCRIPT)],
    ['UB-INJ-004', first(text, agent ? JNDI : EXPRESSION)],
    ['UB-INJ-005', agent ? null : traversal(raw, text, pathLike)],
    ['UB-INJ-006', address ? internalAddress(raw) : null],
    [
      'UB-INJ-007',
      (agent ? first(text, SCANNER_AGENT) : null) ?? first(text, CALLBACK),
    ],
  ];

  return found.flatMap(([ruleId, hit]) =>
    hit
      ? [
          {
            ruleId,
            matchClass: hit.matchClass,
            extract: extractOf(value, text, hit.at),
          },
        ]
      : []
  );
}
