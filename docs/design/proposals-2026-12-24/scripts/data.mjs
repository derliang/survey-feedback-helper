// ── 虛構資料 ──
const F = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const G = ['小明', '小華', '大文', '美玲'];
const names = Array.from({ length: 35 }, (_, i) => F[i % 10] + G[Math.floor(i / 10)]);
let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const COMMENTS = ['講得很清楚，例子很好懂', '投影片排版乾淨，重點一看就知道', '聲音可以再大一點', '跟台下有互動，不會想睡', '內容很充實，但時間有點超過', '眼神可以多看大家', '書的重點整理得很好', '結尾的提問很有意思', '', ''];
const LONG = '參考資料放在這裡 https://example.com/reading-notes/2026/autumn-semester/group-presentation-materials/final-version-with-appendix-and-references?from=classroom&lang=zh-TW 可以看看';
const FB_HEAD = ['時間戳記', '我的名字', '我的座號', '被回饋者姓名', '她的座號', '她的書名', '簡報內容（充實度）：', '表達清楚', '創意', '台風', '同學的具體回饋'];
const FB_ROWS = [];
for (let k = 1; k <= 4; k++)
  for (let i = 0; i < 35; i++) {
    const t = (i + k * 3) % 35;
    FB_ROWS.push([`2026-10-12 13:${String((FB_ROWS.length) % 60).padStart(2, '0')}:10`, names[i], i + 1, names[t], t + 1, pick(['小王子', '夢的解析', '被討厭的勇氣']), 6 + Math.floor(rnd() * 5), 5 + Math.floor(rnd() * 6), 5 + Math.floor(rnd() * 6), 6 + Math.floor(rnd() * 5), t === 0 && k === 1 ? LONG : pick(COMMENTS)]);
  }
const OP_HEAD = ['時間戳記', '課程滿意度', '喜歡的學習方式', '想參加的活動', '其他建議'];
const SUG = ['希望多做實驗', '作業可以少一點', '老師講解很清楚', '進度太快', '期待戶外教學', '分組討論很有趣', '謝謝老師', '', '', LONG];
const OP_ROWS = Array.from({ length: 34 }, (_, i) => [`2026-10-10 10:${String(i).padStart(2, '0')}:00`, pick([5, 5, 4, 4, 4, 3, 3, 2, 1]), pick(['實作', '實作', '討論', '講述']), pick(['籃球, 閱讀', '閱讀', '籃球', '手作', '籃球, 手作', '閱讀, 手作']), SUG[i % SUG.length]]);
const POSTS = ['班長', '副班長'];
const VOTE_HEAD = ['時間戳記', '你的座號', ...POSTS];
const VOTE_ROWS = Array.from({ length: 33 }, (_, i) => [`2026-09-02 08:${String(i).padStart(2, '0')}:00`, i + 1, pick([names[0], names[0], names[1], names[2]]), pick([names[3], names[4], names[4], names[5]])]);


export { names, FB_ROWS, OP_ROWS, VOTE_ROWS };
