import './styles.css';
import { getConfig, type Config } from './api';
import { parseHash, type Route } from './router';
import { badge, callout, card, errorText, h, mount } from './ui';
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
  if (!first || first === 'new') return { render: renderNewDeal, section: 'new', title: 'New deal' };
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
      'Page not found',
      h('p', null, `There is no page at “${route.path}”.`),
      h('p', null, h('a', { href: '#/', class: 'btn btn-primary' }, 'Go to New deal')),
    ),
  );
}

function navLink(href: string, label: string, section: string, active: string): HTMLElement {
  return h('a', { href, class: `nav-link${section === active ? ' is-active' : ''}` }, label);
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
      h('a', { href: '#/', class: 'brand-name' }, 'KNOCK'),
      h('span', { class: 'brand-tag' }, 'a wallet with a door'),
    ),
    nav,
  );

  const netbar = h(
    'div',
    { class: 'netbar' },
    badge('amber', 'Stellar TESTNET'),
    h('span', null, 'test dollars only · no real money · throwaway keys'),
  );

  const footer = h(
    'footer',
    { class: 'footer' },
    h(
      'p',
      null,
      'KNOCK — money waits at the door until you say yes. Each accepted payment lives alone at its own address with a dated note.',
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
      navLink('#/', 'New deal', 'new', active),
      navLink('#/pockets', 'Pockets', 'pockets', active),
      navLink('#/spend', 'Spend', 'spend', active),
      h('a', { href: '#/judge', class: `nav-link nav-judge${active === 'judge' ? ' is-active' : ''}` }, 'Try to break it'),
    );
  };

  async function renderRoute(): Promise<void> {
    const route = parseHash();
    const page = resolvePage(route);
    paintNav(page.section);
    document.title = `${page.title} — KNOCK (Stellar testnet)`;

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
            'Cannot reach the local KNOCK server',
            h('p', null, errorText(e)),
            h('p', { class: 'hint' }, 'Start it from the project folder with “npm start” (or “npm run dev” while developing), then reload this page.'),
          ),
        );
        return;
      }
    }

    try {
      await page.render(container, route, cfg);
    } catch (e: any) {
      mount(
        container,
        callout(
          'red',
          'Something went wrong on this page',
          h('p', null, errorText(e)),
          h('p', { class: 'hint' }, 'Nothing was sent unless a transaction link is shown. Reload the page or check that the local server is running.'),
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
