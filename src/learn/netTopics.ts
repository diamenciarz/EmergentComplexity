import type { Topic } from './topics';
import { h } from '../ui/dom';
import { md } from './markup';
import { plot } from '../categories/conv/plot';
import { wireBytes } from './coding';

const NS = 'http://www.w3.org/2000/svg';
function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

/* ------------------------------------------------------- encapsulation */

type Part = 'eth' | 'ip' | 'tcp' | 'data' | 'fcs';
const PART: Record<Part, { label: string; w: number; colour: string }> = {
  eth: { label: 'Eth', w: 40, colour: '#ea580c' },
  ip: { label: 'IP', w: 36, colour: '#9333ea' },
  tcp: { label: 'TCP', w: 40, colour: '#16a34a' },
  data: { label: 'HTTP data', w: 70, colour: '#2563eb' },
  fcs: { label: 'FCS', w: 26, colour: '#ea580c' },
};
const STACK = [
  { name: 'Application', unit: 'message', colour: '#2563eb' },
  { name: 'Transport', unit: 'segment', colour: '#16a34a' },
  { name: 'Internet', unit: 'packet', colour: '#9333ea' },
  { name: 'Link', unit: 'frame', colour: '#ea580c' },
  { name: 'Physical', unit: 'bits', colour: '#64748b' },
];
const MAC = { laptop: 'a4:83:e7:1c:20:5d', router: '3c:52:82:0a:77:01', next: '00:1b:21:9f:c3:4e' };
const FRAME: Part[] = ['eth', 'ip', 'tcp', 'data', 'fcs'];
interface Stage { col: number; row: number; parts: Part[] | 'bits'; ttl: number; hop: 0 | 1; text: string }
const STAGES: Stage[] = [
  { col: 0, row: 0, parts: ['data'], ttl: 64, hop: 0, text: 'Your browser writes an **HTTP request**, a few lines of plain text: `GET /index.html`. It knows nothing about cables, routers or lost packets. It hands the text to the layer below and trusts it to arrive.' },
  { col: 0, row: 1, parts: ['tcp', 'data'], ttl: 64, hop: 0, text: '**TCP** puts a 20-byte header in front: the source and destination **ports** (which program on each machine: port 80 is the web server), a sequence number so the receiver can put pieces back in order and ask for missing ones, and a checksum. Header plus data is a **segment**.' },
  { col: 0, row: 2, parts: ['ip', 'tcp', 'data'], ttl: 64, hop: 0, text: '**IP** adds its own 20-byte header: the **IP addresses** of your laptop and of the server, a protocol number (6 means “TCP is inside”) and a time-to-live counter. Header plus segment is a **packet**. IP treats the segment as an opaque blob.' },
  { col: 0, row: 3, parts: FRAME, ttl: 64, hop: 0, text: '**Ethernet** (or Wi-Fi) wraps the packet in a **frame** addressed to the next machine on the same wire only: your router’s **MAC address**, not the server’s. A 4-byte checksum, the FCS, goes at the end so the receiver can spot damaged frames.' },
  { col: 0, row: 4, parts: 'bits', ttl: 64, hop: 0, text: 'The network card turns the frame into a signal: voltages on copper, flashes of light in a fibre, or radio waves. At this layer there are no headers, just a stream of bits.' },
  { col: 1, row: 4, parts: 'bits', ttl: 64, hop: 0, text: 'The router’s network card hears the signal and turns it back into bits.' },
  { col: 1, row: 3, parts: FRAME, ttl: 64, hop: 0, text: 'The router checks the FCS (a damaged frame is silently dropped) and sees its own MAC address as the destination. It peels off the Ethernet header and trailer.' },
  { col: 1, row: 2, parts: ['ip', 'tcp', 'data'], ttl: 63, hop: 0, text: 'A router works at the **Internet layer**: it reads only the IP header, looks the destination address up in its routing table, and lowers the time-to-live from 64 to 63 (a packet stuck in a loop dies at 0). It never opens the TCP segment or reads your request.' },
  { col: 1, row: 3, parts: FRAME, ttl: 63, hop: 1, text: 'For the next link it builds a **brand-new frame**: new source and destination MAC addresses, new FCS. The IP addresses stay the same for the whole trip; the MAC addresses change at every hop.' },
  { col: 1, row: 4, parts: 'bits', ttl: 63, hop: 1, text: 'Out it goes as a signal again. A real request crosses ten to twenty routers; each one repeats the last three steps.' },
  { col: 2, row: 4, parts: 'bits', ttl: 63, hop: 1, text: 'The server’s network card receives the bits.' },
  { col: 2, row: 3, parts: FRAME, ttl: 63, hop: 1, text: 'The link layer checks the FCS and the MAC address, strips the frame and passes the packet up.' },
  { col: 2, row: 2, parts: ['ip', 'tcp', 'data'], ttl: 63, hop: 1, text: 'IP sees its own address as the destination, reads protocol 6, strips its header and hands the segment to TCP.' },
  { col: 2, row: 1, parts: ['tcp', 'data'], ttl: 63, hop: 1, text: 'TCP reads destination port 80 and delivers the data to the web-server program listening on it. It also sends back an acknowledgement, so your laptop knows this piece arrived.' },
  { col: 2, row: 0, parts: ['data'], ttl: 63, hop: 1, text: 'The server reads `GET /index.html`, exactly what the browser wrote. Each layer only ever read the header that its twin on the other side wrote: that is what makes the layers independent.' },
];

function headerRows(st: Stage): HTMLElement {
  const parts = st.parts === 'bits' ? FRAME : st.parts;
  const row = (p: Part, text: string) => h('div', { class: 'enc-field' }, h('span', { class: 'enc-tag', style: { background: PART[p].colour } }, PART[p].label), h('span', {}, ...md(text)));
  const [src, dst] = st.hop === 0 ? [`${MAC.laptop} (laptop)`, `${MAC.router} (router)`] : [`${MAC.router} (router)`, `${MAC.next} (next router)`];
  const out: HTMLElement[] = [];
  if (parts.includes('eth')) out.push(row('eth', `to \`${dst}\` · from \`${src}\` · type IPv4 · 14 bytes`));
  if (parts.includes('ip')) out.push(row('ip', `from \`192.168.1.20\` · to \`93.184.216.34\` · TTL **${st.ttl}** · protocol 6 (TCP) · 20 bytes`));
  if (parts.includes('tcp')) out.push(row('tcp', 'from port `51514` · to port `80` · seq `1`, flags PSH ACK · 20 bytes'));
  if (parts.includes('data')) out.push(row('data', '`GET /index.html HTTP/1.1` `Host: example.com` · 48 bytes'));
  if (parts.includes('fcs')) out.push(row('fcs', 'CRC-32 checksum of the whole frame · 4 bytes'));
  return h('div', { class: 'enc-fields' }, out);
}

/** A request travelling down the sender's stack, through a router and up the receiver's, gaining and losing headers. */
export function encapsulationWidget(): HTMLElement {
  const W = 720, H = 334, colW = 216, rowH = 46, gap = 8, top = 40;
  const colX = [120, 360, 600];
  const rowY = (r: number) => top + r * (rowH + gap);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'net-svg', role: 'img' });
  const titles = ['Your laptop', 'Router', 'Web server'];
  const rowEls: SVGRectElement[][] = [];
  colX.forEach((cx, c) => {
    svg.append(s('text', { x: cx, y: 22, 'text-anchor': 'middle', class: 'net-title' }, titles[c]));
    rowEls.push([]);
    STACK.forEach((L, r) => {
      if (c === 1 && r < 2) return;
      const rect = s('rect', { x: cx - colW / 2, y: rowY(r), width: colW, height: rowH, rx: 6, class: 'net-row', style: `--c:${L.colour}` });
      rowEls[c][r] = rect;
      svg.append(rect, s('text', { x: cx - colW / 2 + 7, y: rowY(r) + 13, class: 'net-layer' }, L.name));
    });
  });
  svg.append(s('text', { x: colX[1], y: rowY(1) + 10, 'text-anchor': 'middle', class: 'net-note' }, 'a router only goes'),
    s('text', { x: colX[1], y: rowY(1) + 24, 'text-anchor': 'middle', class: 'net-note' }, 'up to the Internet layer'));
  const wireY = rowY(4) + rowH + 14;
  for (const [a, b] of [[0, 1], [1, 2]]) {
    svg.append(s('path', { d: `M${colX[a]},${rowY(4) + rowH} V${wireY} H${colX[b]} V${rowY(4) + rowH}`, class: 'net-wire' }));
  }
  svg.append(s('text', { x: (colX[1] + colX[2]) / 2, y: wireY - 4, 'text-anchor': 'middle', class: 'net-note' }, '(and many more routers)'));
  const pkt = s('g', {});
  svg.append(pkt);

  let i = 0, x = colX[0], y = rowY(0), anim = 0, playing = false, timer = 0;
  const caption = h('p', { class: 'enc-caption' });
  const fields = h('div', {});
  const counter = h('span', { class: 'muted small' });
  const playBtn = h('button', { class: 'btn small', onclick: () => (playing ? stop() : play()) }, '▶ Play');

  const drawPacket = (st: Stage) => {
    pkt.replaceChildren();
    const py = 17, ph = 24;
    if (st.parts === 'bits') {
      const w = 198;
      pkt.append(s('rect', { x: -w / 2, y: py, width: w, height: ph, rx: 4, class: 'net-bits' }),
        s('text', { x: 0, y: py + 16, 'text-anchor': 'middle', class: 'net-bitstext' }, '10101011 00111100 01010010 1000…'));
      return;
    }
    const total = st.parts.reduce((a, p) => a + PART[p].w, 0);
    let px = -total / 2;
    for (const p of st.parts) {
      const P = PART[p];
      pkt.append(s('rect', { x: px, y: py, width: P.w, height: ph, fill: P.colour, stroke: 'rgba(0,0,0,0.25)' }),
        s('text', { x: px + P.w / 2, y: py + 16, 'text-anchor': 'middle', class: 'net-part' }, P.label));
      px += P.w;
    }
  };
  const render = (animate: boolean) => {
    const st = STAGES[i];
    rowEls.forEach((col, c) => col.forEach((r, k) => r?.classList.toggle('active', c === st.col && k === st.row)));
    drawPacket(st);
    caption.replaceChildren(...md(st.text));
    fields.replaceChildren(headerRows(st));
    counter.textContent = `Step ${i + 1} of ${STAGES.length} · ${STACK[st.row].name} layer · the unit here is a ${STACK[st.row].unit}`;
    const tx = colX[st.col], ty = rowY(st.row);
    cancelAnimationFrame(anim);
    if (!animate) { x = tx; y = ty; pkt.setAttribute('transform', `translate(${x},${y})`); return; }
    const fx = x, fy = y, t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 450), e = k * k * (3 - 2 * k);
      x = fx + (tx - fx) * e; y = fy + (ty - fy) * e;
      pkt.setAttribute('transform', `translate(${x},${y})`);
      if (k < 1) anim = requestAnimationFrame(tick);
    };
    anim = requestAnimationFrame(tick);
  };
  const go = (k: number) => { i = Math.max(0, Math.min(STAGES.length - 1, k)); render(true); };
  const stop = () => { playing = false; clearInterval(timer); playBtn.textContent = '▶ Play'; };
  const play = () => {
    if (i === STAGES.length - 1) { i = 0; render(false); }
    playing = true; playBtn.textContent = '⏸ Pause';
    timer = window.setInterval(() => {
      if (!svg.isConnected) { stop(); return; }
      if (i >= STAGES.length - 1) stop(); else go(i + 1);
    }, 2600);
  };
  render(false);
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Encapsulation: follow one web request across the network'),
    svg as unknown as HTMLElement,
    h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => { stop(); go(0); } }, '⏮'),
      h('button', { class: 'btn small', onclick: () => { stop(); go(i - 1); } }, '◀ Back'),
      playBtn,
      h('button', { class: 'btn small', onclick: () => { stop(); go(i + 1); } }, 'Next ▶'),
      counter),
    caption, fields);
}

/* ------------------------------------------------------------ OSI map */

interface OsiLayer { n: number; name: string; job: string; unit: string; address: string; devices: string; acronyms: string }
const OSI: OsiLayer[] = [
  { n: 7, name: 'Application', job: 'The protocols programs speak to each other: fetch a page, look up a name, send a mail.', unit: 'message (or just “data”)', address: 'names and URLs: `example.com`, `https://…/index.html`', devices: 'your browser and the server program; “layer 7” load balancers and firewalls that read URLs', acronyms: 'HTTP, HTTPS, DNS, SMTP, IMAP, SSH, FTP, DHCP, WebSocket, gRPC' },
  { n: 6, name: 'Presentation', job: 'How the data is represented: character sets, formats, compression, encryption.', unit: 'data', address: 'none', devices: 'none of its own; done by libraries inside the application', acronyms: 'UTF-8, JSON, XML, JPEG, gzip, TLS (often placed here)' },
  { n: 5, name: 'Session', job: 'Opening, keeping and closing a conversation, and resuming it after a break.', unit: 'data', address: 'session ids, cookies', devices: 'none of its own', acronyms: 'TLS sessions, RPC, NetBIOS, the sockets API (loosely)' },
  { n: 4, name: 'Transport', job: 'From one *program* to another: ports, splitting into pieces, and (for TCP) reliable, ordered delivery with flow and congestion control.', unit: 'segment (TCP) or datagram (UDP)', address: 'port numbers: 80 = HTTP, 443 = HTTPS, 53 = DNS, 22 = SSH', devices: 'the operating system of each end host; NAT boxes rewrite ports', acronyms: 'TCP, UDP, QUIC, SCTP, port, socket, ACK, SYN, MSS' },
  { n: 3, name: 'Network', job: 'From one *machine* to another anywhere on the internet: global addresses and routing hop by hop.', unit: 'packet', address: 'IP addresses: `93.184.216.34`, `2606:2800:220:1::`', devices: 'routers, “layer 3” switches', acronyms: 'IP, IPv4, IPv6, ICMP (ping, traceroute), TTL, NAT, BGP, OSPF, subnet, CIDR' },
  { n: 2, name: 'Data link', job: 'From one machine to the *next one on the same link*: framing, local addresses, spotting damaged frames, sharing the medium.', unit: 'frame', address: 'MAC addresses: `a4:83:e7:1c:20:5d`, burned into each network card', devices: 'switches, Wi-Fi access points, network cards', acronyms: 'Ethernet (IEEE 802.3), Wi-Fi (802.11), MAC, ARP, VLAN, FCS, CRC, PPP' },
  { n: 1, name: 'Physical', job: 'Bits as signals: voltage levels, light pulses or radio waves, and the connectors and cables that carry them.', unit: 'bit (or symbol)', address: 'none', devices: 'cables, fibre, antennas, repeaters, hubs, modems', acronyms: '1000BASE-T, RJ45, DSL, DOCSIS, 5G NR, QAM, fibre, coax' },
];
/** TCP/IP layers and the OSI layers each one spans. */
const TCPIP = [
  { name: 'Application', osi: [7, 6, 5], colour: '#2563eb' },
  { name: 'Transport', osi: [4], colour: '#16a34a' },
  { name: 'Internet', osi: [3], colour: '#9333ea' },
  { name: 'Link', osi: [2, 1], colour: '#ea580c' },
];

/** The seven OSI layers beside the four TCP/IP layers; click one for what it does and the acronyms that live there. */
export function osiMap(): HTMLElement {
  const W = 620, rowH = 38, top = 30, H = top + 7 * rowH + 10;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'net-svg osi-svg', role: 'img' });
  const detail = h('div', { class: 'osi-detail' });
  let sel = 4;
  const y = (n: number) => top + (7 - n) * rowH;
  svg.append(s('text', { x: 130, y: 18, 'text-anchor': 'middle', class: 'net-title' }, 'OSI model (1984)'),
    s('text', { x: 440, y: 18, 'text-anchor': 'middle', class: 'net-title' }, 'TCP/IP model (what runs)'));
  const osiRects = new Map<number, SVGRectElement>();
  const tcpRects: SVGRectElement[] = [];
  const colourOf = (n: number) => TCPIP.find((t) => t.osi.includes(n))!.colour;
  for (const L of OSI) {
    const g = s('g', { class: 'osi-btn' });
    const r = s('rect', { x: 20, y: y(L.n) + 3, width: 220, height: rowH - 6, rx: 6, class: 'net-row', style: `--c:${colourOf(L.n)}` });
    osiRects.set(L.n, r);
    g.append(r, s('text', { x: 34, y: y(L.n) + rowH / 2 + 4, class: 'net-layer big' }, `${L.n}  ${L.name}`));
    g.addEventListener('click', () => { sel = L.n; render(); });
    svg.append(g);
  }
  TCPIP.forEach((T) => {
    const a = Math.max(...T.osi), b = Math.min(...T.osi);
    const g = s('g', { class: 'osi-btn' });
    const r = s('rect', { x: 330, y: y(a) + 3, width: 220, height: (a - b + 1) * rowH - 6, rx: 6, class: 'net-row', style: `--c:${T.colour}` });
    tcpRects.push(r);
    g.append(r, s('text', { x: 440, y: (y(a) + y(b) + rowH) / 2 + 4, 'text-anchor': 'middle', class: 'net-layer big' }, T.name));
    g.addEventListener('click', () => { sel = a; render(); });
    svg.append(g);
    for (const n of T.osi) svg.append(s('line', { x1: 240, x2: 330, y1: y(n) + rowH / 2, y2: (y(a) + y(b) + rowH) / 2, class: 'osi-link' }));
  });
  const render = () => {
    const L = OSI.find((o) => o.n === sel)!;
    osiRects.forEach((r, n) => r.classList.toggle('active', n === sel));
    TCPIP.forEach((T, k) => tcpRects[k].classList.toggle('active', T.osi.includes(sel)));
    const T = TCPIP.find((t) => t.osi.includes(sel))!;
    detail.replaceChildren(
      h('h4', {}, `Layer ${L.n}: ${L.name}`, h('span', { class: 'muted' }, ` · part of TCP/IP’s ${T.name} layer`)),
      h('p', {}, md(L.job)),
      h('dl', { class: 'osi-dl' },
        h('dt', {}, 'Unit of data'), h('dd', {}, ...md(L.unit)),
        h('dt', {}, 'Addresses'), h('dd', {}, ...md(L.address)),
        h('dt', {}, 'Who does it'), h('dd', {}, ...md(L.devices)),
        h('dt', {}, 'Acronyms you meet here'), h('dd', {}, ...md(L.acronyms))));
  };
  render();
  return h('div', { class: 'widget' }, h('div', { class: 'widget-title' }, 'OSI and TCP/IP side by side: click a layer'), svg as unknown as HTMLElement, detail);
}

/* ------------------------------------------------------------ overhead */

/** How much of the wire carries your data, for payloads from one keystroke to a full-size segment. */
export function overheadWidget(): HTMLElement {
  let payload = 1;
  const MAX = 1460;
  const bar = h('div', { class: 'ovh-bar' });
  const legend = h('div', { class: 'legend' });
  const out = h('p', { class: 'small' });
  const plotBox = h('div', {});
  const slider = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0' });
  const fromSlider = (v: number) => Math.max(1, Math.round(MAX ** (v / 1000)));
  const toSlider = (p: number) => String(Math.round((Math.log(p) / Math.log(MAX)) * 1000));
  const val = h('span', { class: 'pl-val' });
  const parts = [
    { k: 'app', label: 'your data', colour: '#2563eb' },
    { k: 'tcp', label: 'TCP header', colour: '#16a34a' },
    { k: 'ip', label: 'IP header', colour: '#9333ea' },
    { k: 'pad', label: 'padding', colour: '#94a3b8' },
    { k: 'eth', label: 'Ethernet header + FCS', colour: '#ea580c' },
    { k: 'phy', label: 'preamble + gap', colour: '#64748b' },
  ] as const;
  const eff = (p: number) => { const b = wireBytes(p); return (100 * b.app) / b.total; };
  const render = () => {
    const b = wireBytes(payload);
    val.textContent = `${payload} byte${payload === 1 ? '' : 's'}`;
    bar.replaceChildren(...parts.filter((p) => b[p.k] > 0).map((p) => h('span', { style: { flex: String(b[p.k]), background: p.colour }, title: `${p.label}: ${b[p.k]} bytes` })));
    legend.replaceChildren(...parts.filter((p) => b[p.k] > 0).map((p) => h('span', {}, h('i', { style: { background: p.colour } }), `${p.label} ${b[p.k]} B`)));
    out.replaceChildren(...md(`**${b.total} bytes** go on the wire to deliver ${payload} byte${payload === 1 ? '' : 's'} of yours: **${eff(payload).toFixed(1)}%** is your data.`));
    plotBox.replaceChildren(plot(eff, { x0: 1, x1: MAX, y0: 0, y1: 100, width: 460, height: 170, xLabel: 'bytes of data per segment', yLabel: '% of the wire that is data', marks: [{ x: payload, label: `${payload} B` }] }));
  };
  slider.addEventListener('input', () => { payload = fromSlider(Number(slider.value)); render(); });
  const preset = (label: string, p: number) => h('button', { class: 'btn small', onclick: () => { payload = p; slider.value = toSlider(p); render(); } }, label);
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'The cost of layers: headers on the wire'),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Data in one segment: ', val), slider),
    h('div', { class: 'row' }, preset('One SSH keystroke', 1), preset('A DNS query', 40), preset('A chat message', 200), preset('Full-size segment', MAX)),
    bar, legend, out, plotBox,
    h('p', { class: 'muted small' }, md('A 1500-byte Ethernet frame minus 40 bytes of IP and TCP headers leaves 1460 bytes for data, the usual *maximum segment size* (MSS). Small messages pay almost entirely for envelopes, which is why protocols batch writes (Nagle’s algorithm) and why video streams use full-size packets.')));
}

/* -------------------------------------------------------------- lesson */

export const NET_TOPICS: Topic[] = [
  {
    id: 'net-layers',
    section: 'Networks',
    title: 'Layers: the OSI and TCP/IP models',
    summary: 'Why the internet is built as a stack of protocols, how a request gets wrapped in headers on the way down and unwrapped on the way up, and where every acronym lives.',
    blocks: [
      'Sending a web page from a server in another country to your laptop involves a staggering list of problems: turning bits into light and radio, sharing one Wi-Fi channel between twenty phones, finding a path through thousands of independently run networks, recovering lost pieces, and agreeing on what `GET /index.html` means. No single program solves all of that. The internet splits the work into **layers**, each solving one problem and relying on the layer below for everything else.',
      { h: 'Protocols and the stack' },
      'A [[protocol]] is an agreement between two machines about the messages they exchange: their format, their order and what each one means. Each layer has its own protocols, and the layers form a stack. The rule of the stack is simple:',
      { list: [
        '**A layer uses the service of the layer below** without knowing how it works. TCP asks IP to “deliver this to 93.184.216.34” and does not care whether it travels over fibre, Wi-Fi or a satellite.',
        '**A layer talks to its twin on the other machine.** The sender’s TCP and the receiver’s TCP exchange sequence numbers and acknowledgements as if they were directly connected, even though every byte actually goes down one stack and up the other.',
      ] },
      'This is how the postal system works too. You write a letter (the content), put it in an envelope with an address (one layer), the post office puts many envelopes into a bag labelled with the next sorting centre (another layer), and the bag rides in a truck (the physical layer). Nobody at the sorting centre reads your letter, and you never learn which truck carried it.',
      { h: 'Encapsulation: envelopes inside envelopes' },
      'On the way down, each layer takes what it was given, treats it as an opaque payload, and puts its own [[header]] in front: [[encapsulation]]. On the way up, each layer reads and removes its header and passes the rest up. Step through one web request:',
      { widget: encapsulationWidget },
      'Watch the router in the middle. It unwraps only as far as the IP header, because routing is all it does. The IP addresses stay fixed from end to end, while the MAC addresses on the outer envelope are rewritten at every hop. That split is the heart of the design: the [[ip-address]] says *where the packet is finally going*; the [[mac-address]] says *which machine on this wire should pick it up next*.',
      'The same chunk of data gets a different name at each layer, and people really do use them precisely: a **segment** at the transport layer, a **packet** at the network layer, a **frame** at the link layer, **bits** on the wire. The general term is [[pdu|protocol data unit]].',
      { h: 'Two models: OSI and TCP/IP' },
      'There are two famous ways to slice the stack. The [[osi-model|OSI model]] was designed by a standards committee in the late 1970s and has seven layers. The [[tcp-ip-model|TCP/IP model]] describes the protocols the internet actually runs, and has four. TCP/IP won in practice, but OSI’s *numbering* won in vocabulary: engineers say “a layer 2 switch”, “a layer 3 router”, “a layer 7 load balancer” and mean OSI layers. Click through both:',
      { widget: osiMap },
      'OSI’s layers 5 and 6 never really became separate protocols; the jobs exist, but applications do them themselves with libraries. TLS, the “S” in HTTPS, is the classic example of something that does not fit neatly: it encrypts (presentation), keeps sessions (session), and runs on top of TCP inside the application. Many textbooks therefore teach a five-layer hybrid, the TCP/IP model with the physical layer split off from the link layer, which is what the animation above uses.',
      { note: 'Mnemonic for OSI from layer 1 up: **P**lease **D**o **N**ot **T**hrow **S**ausage **P**izza **A**way (Physical, Data link, Network, Transport, Session, Presentation, Application).' },
      { h: 'Why layers are worth it' },
      { list: [
        '**Swap any layer independently.** Wi-Fi replaced Ethernet cables in homes without changing a line of HTTP. HTTP/3 swapped TCP for QUIC without touching IP or Wi-Fi.',
        '**The narrow waist.** Dozens of link technologies sit below and thousands of applications sit above, but nearly everything passes through one protocol in the middle: IP. Any new application works over any network, as long as both speak IP. People draw this as an hourglass.',
        '**The end-to-end principle.** The middle of the network (routers) stays simple and only forwards packets; the hard work, like reliability and encryption, happens at the two ends. That is why a router could forward your request without understanding it.',
      ] },
      { h: 'What layers cost' },
      'Every envelope costs bytes. Each TCP segment carries 20 bytes of TCP header, 20 of IP header, 18 of Ethernet header and checksum, and another 20 bytes of preamble and silence between frames. For big transfers that is a few percent; for tiny messages it is almost everything:',
      { widget: overheadWidget },
      'Real stacks also bend the rules for speed or necessity. Home routers do NAT, rewriting IP addresses *and* TCP ports, which means a “layer 3” box reaches into layer 4. Firewalls look into TCP and even HTTP. These “layer violations” are everywhere, but the layered picture is still the map everyone navigates by.',
      { h: 'Where the standards come from' },
      'Internet protocols are defined in [[rfc|RFCs]], numbered documents published by the IETF since 1969: IP is RFC 791, TCP is RFC 9293 (its 2022 rewrite of RFC 793), HTTP/1.1 semantics are RFC 9110. Link-layer standards like Ethernet (802.3) and Wi-Fi (802.11) come from the IEEE instead. When an acronym puzzles you, finding its layer is usually the fastest way to understand what it is for.',
    ],
  },
];
