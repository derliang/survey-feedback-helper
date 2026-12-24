import { type ComponentChildren, Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { TEMPLATE_FORM_URL } from '../../app/guide-config';
import { QUICK_TEMPLATES, questionsAsText } from '../../app/quick-templates';
import { localizeTemplate, questionHintL, questionsAsTextL } from '../../app/quick-templates.en';
import { currentLang } from '../locale';
import { go, useApp } from '../../app/store';
import { loadDemo } from '../demo';
import { strings as S } from '../strings';
import { AccountChooser, Icon, Notice, RadioGroup } from '../parts/parts';
import { rich as r } from '../parts/rich';
import { useMedia } from '../parts/media';
import { Diagram, DSteps, type FigId } from './diagrams';

/** 教學頁（route=guide）與快速範本（route=templates）：同一個動態載入的 chunk。 */
export default function GuideView() {
  const route = useApp().route;
  return route === 'templates' ? <Templates /> : <Guide />;
}

const SECTION_IDS = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'];

/**
 * 捲動時跟著更新「目前所在項目」（aria-current）；不做捲動動畫。
 * 桌機兩個做法並排，兩張都在畫面內：點了哪一項，就停在那一項，直到它離開畫面才回到「最上面看得到的那一項」。
 */
function useActiveSection(skip: boolean): [string, (id: string) => void] {
  const [active, setActive] = useState(SECTION_IDS[0]!);
  const picked = useRef<string | null>(null);
  useEffect(() => {
    if (skip || typeof IntersectionObserver === 'undefined') return;
    const visible = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        if (picked.current && visible.has(picked.current)) return setActive(picked.current);
        picked.current = null;
        const first = SECTION_IDS.find((id) => visible.has(id));
        if (first) setActive(first);
      },
      { rootMargin: '-80px 0px -55% 0px' },
    );
    for (const id of SECTION_IDS) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [skip]);
  return [
    active,
    (id) => {
      picked.current = id;
      setActive(id);
    },
  ];
}

function NavLinks(props: { active: string; onPick: (id: string) => void }) {
  return (
    <>
      {S.guide.nav.map((n, i) => {
        const id = SECTION_IDS[i]!;
        return (
          <a key={id} class="nvr" href={`#${id}`} aria-current={props.active === id ? 'location' : undefined} onClick={() => props.onPick(id)}>
            {n}
          </a>
        );
      })}
    </>
  );
}

/** 手機（5.47 U10）把次要段落收成折疊列；平板與桌機是一般卡片。 */
function Box(props: { fold: boolean; id: string; title: string; children: ComponentChildren }) {
  if (!props.fold)
    return (
      <section class="card" id={props.id} aria-labelledby={`${props.id}h`}>
        <h2 id={`${props.id}h`}>{props.title}</h2>
        {props.children}
      </section>
    );
  return (
    <details class="card gfold" id={props.id}>
      <summary>
        <h2>{props.title}</h2>
        <Icon name="chevron" />
      </summary>
      <div class="stack">{props.children}</div>
    </details>
  );
}

function Guide() {
  // 手機：先選做法，一次只看一步
  const phone = useMedia('(max-width: 599px)');
  const [method, setMethod] = useState<'g2' | 'g3' | null>(null);
  const [at, setAt] = useState(0);
  const pick = (m: 'g2' | 'g3') => {
    setMethod(m);
    setAt(0);
  };
  const G = S.guide;
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useActiveSection(phone);
  const tryDemo = async () => {
    setLoading(true);
    await loadDemo();
    setLoading(false);
  };
  const steps = (list: string[], figs: FigId[]) => <DSteps steps={list.map((t, i) => ({ fig: figs[i], text: r(t) }))} />;
  /** 做法的步驟：手機一次一步，附「第 n／N 步」與上一步、下一步。 */
  const flow = (list: string[], figs: FigId[]) => {
    if (!phone) return steps(list, figs);
    const i = Math.min(at, list.length - 1);
    return (
      <div class="gstep">
        <p class="hint" aria-live="polite">
          {G.stepOf(i + 1, list.length)}
        </p>
        <DSteps start={i + 1} steps={[{ fig: figs[i], text: r(list[i] ?? '') }]} />
        <div class="btn-row">
          <button class="btn secondary" type="button" disabled={i === 0} onClick={() => setAt(i - 1)}>
            {G.prevStep}
          </button>
          <button class="btn primary" type="button" disabled={i === list.length - 1} onClick={() => setAt(i + 1)}>
            {G.nextStep}
          </button>
        </div>
      </div>
    );
  };
  const lastStep = !phone || at >= G.m2Steps.length - 1;

  const prep = (
    <>
      <p>{G.prepLead}</p>
      {steps(G.prepSteps, ['pre1', 'pre2', 'pre3', 'pre4', 'pre5'])}
      <p class="hint">{r(G.prepAfter)}</p>
      <p class="hint">{G.prepChecked}</p>
    </>
  );

  return (
    <main class="page guide" id="main">
      <button class="btn ghost small" type="button" onClick={() => go('home')}>
        <Icon name="back" />
        {G.back}
      </button>
      <h1>{G.title}</h1>
      <p class="lead">{G.lead}</p>
      {!phone && (
        <details class="toc">
          <summary class="btn secondary toc-s">
            <Icon name="list" />
            <span>{G.tocLabel}</span>
            <Icon name="chevron" />
          </summary>
          <nav class="toc-n" aria-label={G.tocLabel}>
            <NavLinks active={active} onPick={setActive} />
          </nav>
        </details>
      )}

      <div class="gwrap">
        <aside class="grail">
          <nav class="grail-n" aria-label={G.title}>
            <NavLinks active={active} onPick={setActive} />
          </nav>
        </aside>

        <div class="gmain">
          {phone && (
            <>
              <p class="gpick">{G.pickFirst}</p>
              <RadioGroup class="gchoose" aria-label={G.pickFirst}>
                {(['g2', 'g3'] as const).map((m, i) => (
                  <button key={m} type="button" role="radio" aria-checked={method === m} class="tpl-card" onClick={() => pick(m)}>
                    <strong>{G.pickNames[i]}</strong>
                    {m === 'g3' && <span class="tag accent">{G.phonePick}</span>}
                  </button>
                ))}
              </RadioGroup>
            </>
          )}
          <Box fold={phone} id="g1" title={phone ? G.prepFold(G.prepSteps.length) : G.prepTitle}>
            {prep}
          </Box>

          {!phone && <p class="gpick">{G.pick}</p>}
          <div class="methods">
            {(!phone || method === 'g2') && (
            <section class="card" id="g2" aria-labelledby="g2h">
              <div class="mh">
                <span class="tag accent">{G.methodTags[0]}</span>
              </div>
              <h2 id="g2h">{G.m1Title}</h2>
              <p class="who">
                <b>{G.whoLabel}</b>
                {G.m1Who}
              </p>
              {flow(G.m1Steps, ['m1a', 'm1b', 'm1c', 'm1d', 'm1e'])}
              <p>{r(G.m1Later)}</p>
              <p class="hint">{G.m1Scope}</p>
              <details class="fold">
                <summary>
                  <span class="fs">
                    <b>{G.troubleTitle}</b>
                    <span class="hint">{G.troubleSub}</span>
                  </span>
                  <Icon name="chevron" />
                </summary>
                <div class="fb">
                  <ol class="cases">
                    {G.troubleCases.map(([h, b], i) => (
                      <li key={h}>
                        <strong>{h}</strong>
                        <span>{r(b ?? '')}</span>
                        {i === 0 && <Diagram id="case1" />}
                      </li>
                    ))}
                  </ol>
                  <AccountChooser />
                  <Notice
                    kind="info"
                    actions={
                      <a class="btn secondary small" href="#g3" onClick={() => (phone ? pick('g3') : setActive('g3'))}>
                        {G.troubleSwitch}
                      </a>
                    }
                  >
                    {G.troubleAlt}
                  </Notice>
                </div>
              </details>
            </section>
            )}

            {(!phone || method === 'g3') && (
            <section class="card" id="g3" aria-labelledby="g3h">
              <div class="mh">
                <span class="tag accent">{G.methodTags[1]}</span>
              </div>
              <h2 id="g3h">{G.m2Title}</h2>
              <p class="who">
                <b>{G.whoLabel}</b>
                {G.m2Who}
              </p>
              {flow(G.m2Steps, ['m2a', 'm2b'])}
              {lastStep && <p>{G.m2Later}</p>}
              {lastStep && (
              <ul class="dsteps alt">
                <li class="dstep">
                  <Diagram id="m2alt" />
                  <div class="dtx">
                    <p class="hint">{r(G.m2Csv)}</p>
                  </div>
                </li>
              </ul>
              )}
            </section>
            )}
          </div>

          <Box fold={phone} id="g4" title={G.tipsTitle}>
            <ol class="dsteps">
              {G.tips.map((t, i) => (
                <li class="dstep" key={t.h}>
                  {t.fig && <Diagram id={t.fig as FigId} />}
                  <div class="dtx">
                    <span class="num" aria-hidden="true">
                      {i + 1}
                    </span>
                    <div>
                      <strong>{t.h}</strong>
                      <p class="sub">{t.p}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <h3>{G.typesTitle}</h3>
            <div class="typewrap">
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {G.typesHead.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {G.types.map((row) => (
                      <tr key={row[0]}>
                        <td>{row[0]}</td>
                        <td>{row[1]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Diagram id="types" />
            </div>
            <p class="hint">{G.typesNote}</p>
          </Box>

          <Box fold={phone} id="g5" title={G.templateTitle}>
            <p>{G.templateBody}</p>
            {TEMPLATE_FORM_URL ? (
              <a class="btn primary" href={TEMPLATE_FORM_URL} target="_blank" rel="noopener noreferrer">
                {G.templateOpen}
              </a>
            ) : (
              <Notice kind="info">{G.templateSoon}</Notice>
            )}
            <div class="btn-row">
              <button class="btn secondary" type="button" onClick={() => go('templates')}>
                {G.templateToQuick}
              </button>
            </div>
          </Box>

          <Box fold={phone} id="g6" title={G.demoTitle}>
            <p>{G.demoBody}</p>
            <div class="btn-row">
              <button class="btn primary" type="button" disabled={loading} onClick={() => void tryDemo()}>
                {G.demoLoad}
              </button>
            </div>
          </Box>
        </div>
      </div>
    </main>
  );
}

function Templates() {
  const T = S.tpl;
  const phone = useMedia('(max-width: 599px)');
  const [sel, setSel] = useState(QUICK_TEMPLATES[0]?.id ?? '');
  const [copyMsg, setCopyMsg] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const lang = currentLang();
  const tplList = QUICK_TEMPLATES.map((t) => localizeTemplate(t, lang));
  const tpl = tplList.find((t) => t.id === sel) ?? tplList[0];
  if (!tpl) return null;
  const text = lang === 'en' ? questionsAsTextL(tpl, 'en') : questionsAsText(tpl);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMsg({ kind: 'ok', text: T.copied });
    } catch {
      setCopyMsg({ kind: 'warn', text: T.copyFail });
    }
  };

  const card = (t: (typeof tplList)[number], aria: { role?: 'radio'; 'aria-checked'?: boolean; 'aria-expanded'?: boolean }) => (
    <button
      key={t.id}
      type="button"
      {...aria}
      class="tpl-card"
      onClick={() => {
        setSel(t.id);
        setCopyMsg(null);
      }}
    >
      <strong>{t.name}</strong>
      <span>{t.purpose}</span>
      <span class="meta">
        <span class="tag">{T.kindNames[t.kind]}</span> <span class="tag">{T.count(t.questions.length)}</span>{' '}
        <span class="tag">{t.named ? T.named : T.anonymous}</span> <span class="tag">{T.audience(t.audience)}</span>
      </span>
    </button>
  );
  const panel = (
    <section class="card" aria-labelledby="tq">
      <h2 id="tq">
        {T.questionsTitle}・{tpl.name}
      </h2>
      <p class="hint">{T.scaleLabel(tpl.scaleLabels)}</p>
      <ol class="tpl-q">
        {tpl.questions.map((q) => (
          <li key={q.text}>
            {q.text}
            <span class="hint"> — {questionHintL(q, tpl.scale, lang)}</span> {T.todoCheck && <span class="todo-check">{S.paren(T.todoCheck)}</span>}
          </li>
        ))}
      </ol>
      <p class="hint">{T.typeNote}</p>
      <h3>{T.defaultsTitle}</h3>
      <p>{tpl.defaults}</p>
      {tpl.note && <Notice kind="warn">{tpl.note}</Notice>}
      <p class="hint">{T.autoNote}</p>
      <div class="btn-row">
        <button class="btn primary" type="button" onClick={() => void copy()}>
          {T.copy}
        </button>
        <button class="btn secondary" type="button" onClick={() => go('guide')}>
          {T.guide}
        </button>
      </div>
      {copyMsg && <Notice kind={copyMsg.kind}>{copyMsg.text}</Notice>}
      <textarea class="input area" rows={Math.min(14, tpl.questions.length * 2 + 2)} readOnly value={text} aria-label={T.copy} />
    </section>
  );

  return (
    <main class="page guide" id="main">
      <button class="btn ghost small" type="button" onClick={() => go('home')}>
        <Icon name="back" />
        {T.back}
      </button>
      <h1>{T.title}</h1>
      <p class="lead">{T.lead}</p>
      <DSteps
        steps={T.leadSteps.map((t, i) => ({ fig: (['tq1', 'tq2', 'tq3'] as const)[i], text: r(t) }))}
      />
      {phone ? (
        <div class="tpl-grid">
          {tplList.map((t) => (
            <Fragment key={t.id}>
              {card(t, { 'aria-expanded': t.id === tpl.id })}
              {t.id === tpl.id && panel}
            </Fragment>
          ))}
        </div>
      ) : (
        <div class="tpl-split">
          <RadioGroup class="tpl-grid" aria-label={T.pickLabel}>
            {tplList.map((t) => card(t, { role: 'radio', 'aria-checked': t.id === tpl.id }))}
          </RadioGroup>
          {panel}
        </div>
      )}
    </main>
  );
}
