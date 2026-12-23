import { useEffect, useState } from 'preact/hooks';
import { runAllocation } from '../../app/course-app';
import { go, loadCourse, updateCourse, useApp } from '../../app/store';
import { Sheet } from '../parts/parts';
import { C } from './course/common';
import { Rules } from './course/Rules';
import { Result } from './course/Result';

export default function CourseView() {
  const st = useApp();
  const s = st.session;
  const [editRules, setEditRules] = useState(false);
  const [confirmRun, setConfirmRun] = useState(false);
  useEffect(() => {
    void loadCourse();
  }, [s?.surveyId]);
  if (!s) return null;
  const c = s.course;
  const showResult = c.result !== null && !editRules;
  const manualN = (c.result ?? []).filter((a) => a.manual).length;
  const run = () => {
    updateCourse((cur) => runAllocation(s, cur));
    setEditRules(false);
    setConfirmRun(false);
  };
  return (
    <main class="page course-page" id="main">
      <header class="prep-head">
        <h1>{C().step}</h1>
        <p class="meta">{s.name}</p>
      </header>
      {showResult ? (
        <Result onRules={() => setEditRules(true)} />
      ) : (
        <Rules
          hasResult={c.result !== null}
          onBack={() => (c.result !== null ? setEditRules(false) : go('prepare'))}
          onRun={() => (manualN > 0 ? setConfirmRun(true) : run())}
        />
      )}
      {confirmRun && (
        <Sheet
          confirm
          title={C().rerunConfirmTitle}
          onClose={() => setConfirmRun(false)}
          footer={
            <>
              <button class="btn secondary" type="button" onClick={() => setConfirmRun(false)}>
                {C().cancel}
              </button>
              <button class="btn danger grow" type="button" onClick={run} data-testid="rerun-yes">
                {C().rerunConfirmYes}
              </button>
            </>
          }
        >
          <p>{C().rerunConfirmBody(manualN)}</p>
        </Sheet>
      )}
    </main>
  );
}
