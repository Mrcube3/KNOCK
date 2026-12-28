import './styles.css';
import { getConfig, type Config } from './api';
import { parseHash, type Route } from './router';
import { badge, callout, card, errorText, h, mount } from './ui';
import { renderHome } from './pages/home';
import { renderNewDeal } from './pages/newDeal';
import { renderBuyer } from './pages/buyer';
import { renderDoor } from './pages/door';
import { renderPockets } from './pages/pockets';
import { renderSpend } from './pages/spend';
import { renderProof } from './pages/proof';
import { renderJudge } from './pages/judge';

type PageRenderer = (root: HTMLElement, route: Route, cfg: Config) => void | Promise<void>;

function resolvePage(route: Route): { render: PageRenderer; section: string; title: string } {
  const [first] = route.parts;
  if (!first) return { render: renderHome, section: 'home', title: 'Same stolen money. Two shops.' };
  if (first === 'new') return { render: renderNewDeal, section: 'new', title: 'New deal' };
  if (first === 'pay') return { render: renderBuyer, section: 'buyer', title: 'Buyer page' };
  if (first === 'door') return { render: renderDoor, section: 'door', title: 'At the door' };
  if (first === 'pockets') return { render: renderPockets, section: 'pockets', title: 'Pockets' };
  if (first === 'spend') return { render: renderSpend, section: 'spend', title: 'Spend' };
  if (first === 'proof') return { render: renderProof, section: 'proof', title: 'Proof' };
  if (first === 'judge') return { render: renderJudge, section: 'judge', title: 'Try to break it' };
  return { render: renderNotFound, section: '', title: 'Page not found' };
}

function renderNotFound(root: HTMLElement, route: Route): void {
  mount(
    root,
    card(
      'No such page',
      h('p', null, `There is no page at “${route.path}”.`),
      h('p', null, h('a', { href: '#/', class: 'btn btn-primary' }, 'Go to the first page')),
    ),
  );
}

function navLink(href: string, label: string, section: string, active: string): HTMLElement {
  return h('a', { href, class: `nav-link${section === active ? ' is-active' : ''}` }, label);
}

/** Small door-arch seal next to the wordmark. Decorative only. */
function brandMark(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 36 36');
  svg.setAttribute('width', '34');
  svg.setAttribute('height', '34');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'brand-mark');
  const defs = document.createElementNS(ns, 'defs');
  const grad = document.createElementNS(ns, 'linearGradient');
  grad.setAttribute('id', 'knock-mark-grad');
  grad.setAttribute('x1', '0');
  grad.setAttribute('y1', '0');
  grad.setAttribute('x2', '1');
  grad.setAttribute('y2', '1');
  for (const [offset, color] of [['0%', '#5b4bf0'], ['100%', '#8b6bff']]) {
    const stop = document.createElementNS(ns, 'stop');
    stop.setAttribute('offset', offset);
    stop.setAttribute('stop-color', color);
    grad.appendChild(stop);
  }
  defs.appendChild(grad);
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', '36');
  bg.setAttribute('height', '36');
  bg.setAttribute('rx', '10');
  bg.setAttribute('fill', 'url(#knock-mark-grad)');
  bg.setAttribute('class', 'mark-bg');
  const arch = document.createElementNS(ns, 'path');
  arch.setAttribute('d', 'M11 28V15a7 7 0 0 1 14 0v13');
  arch.setAttribute('fill', 'none');
  arch.setAttribute('class', 'mark-line');
  arch.setAttribute('stroke-width', '2.2');
  const door = document.createElementNS(ns, 'path');
  door.setAttribute('d', 'M18 8v20');
  door.setAttribute('class', 'mark-line');
  door.setAttribute('stroke-width', '1.6');
  const knob = document.createElementNS(ns, 'circle');
  knob.setAttribute('cx', '18');
  knob.setAttribute('cy', '18');
  knob.setAttribute('r', '2.1');
  knob.setAttribute('class', 'mark-dot');
  svg.append(defs, bg, arch, door, knob);
  return svg;
}

let cfg: Config | null = null;

async function boot(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;
  app.replaceChildren();

  const outlet = h('main', { id: 'outlet', class: 'outlet' });
  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' });

  const header = h(
    'header',
    { class: 'topbar' },
    h(
      'div',
      { class: 'brand' },
      h('a', { href: '#/', class: 'brand-link', 'aria-label': 'KNOCK home' }, brandMark(), h('span', { class: 'brand-name' }, 'KNOCK')),
      h('span', { class: 'brand-tag' }, 'a wallet with a door'),
    ),
    nav,
  );

  const netbar = h(
    'div',
    { class: 'netbar' },
    badge('blue', 'Stellar testnet'),
    h('span', null, 'test dollars only · no real money'),
  );

  const footer = h(
    'footer',
    { class: 'footer' },
    h(
      'p',
      null,
      'KNOCK — money waits at the door until you say yes. Each accepted payment gets its own address and a dated note written by Stellar.',
    ),
    h(
      'p',
      { class: 'hint' },
      'Green means “not on this list at this time”. It never means safe or clean. KNOCK cannot know money is stolen before someone reports it and cannot stop a freeze. This does not stop a freeze and is not legal advice.',
    ),
  );

  app.append(header, netbar, outlet, footer);

  const paintNav = (active: string): void => {
    mount(
      nav,
      navLink('#/', 'Two shops', 'home', active),
      navLink('#/new', 'New deal', 'new', active),
      navLink('#/pockets', 'Pockets', 'pockets', active),
      navLink('#/spend', 'Spend', 'spend', active),
      h('a', { href: '#/judge', class: `nav-link nav-judge${active === 'judge' ? ' is-active' : ''}` }, 'Try to break it'),
    );
  };

  async function renderRoute(): Promise<void> {
    const route = parseHash();
    const page = resolvePage(route);
    paintNav(page.section);
    document.title = `${page.title} — KNOCK`;

    const container = h('div', { class: 'page' });
    outlet.replaceChildren(container);
    window.scrollTo(0, 0);

    if (!cfg) {
      mount(container, h('p', { class: 'loading' }, 'Loading…'));
      try {
        cfg = await getConfig();
      } catch (e: any) {
        mount(
          container,
          callout(
            'red',
            'The KNOCK server is not answering',
            h('p', null, errorText(e)),
            h('p', { class: 'hint' }, 'Reload in a moment. If you run KNOCK yourself, start it with “npm start”.'),
          ),
        );
        return;
      }
    }

    if (cfg.networkReset) {
      mount(
        container,
        callout('amber', 'The Stellar test network was reset', h('p', null, 'This happens from time to time, and it wipes every test contract. The demo needs to be set up again with “npm run deploy”. The code and the tests are not affected.')),
      );
      return;
    }

    try {
      await page.render(container, route, cfg);
    } catch (e: any) {
      mount(
        container,
        callout(
          'red',
          'This page could not finish loading',
          h('p', null, errorText(e)),
          h('p', { class: 'hint' }, 'Nothing was sent unless a transaction link is shown. Reload to try again.'),
        ),
      );
    }
  }

  window.addEventListener('hashchange', () => {
    void renderRoute();
  });
  await renderRoute();
}

void boot();
