# 組成成品頁 index.html 與壓縮後的圖片。用法：python page.py
import pymupdf, os, html
S = os.path.dirname(os.path.abspath(__file__))
NOW = os.path.join(S, 'now')
SITE = os.path.join(S, 'site')
IMG = os.path.join(SITE, 'img')
OUT = os.path.join(SITE, 'pub')
os.makedirs(os.path.join(OUT, 'i'), exist_ok=True)
FILES = []
SEEN = {}


def jpg(src, name, maxw=None, clip=None):
    """src 轉 jpg 放進 pub/i；clip=(x0,y0,x1,y1) 用比例裁切。回傳 (相對路徑, 寬, 高)。"""
    assert SEEN.setdefault(name, (src, clip)) == (src, clip), f"圖片名稱重複：{name}"
    pix = pymupdf.Pixmap(src)
    if pix.alpha:
        pix = pymupdf.Pixmap(pix, 0)
    if pix.colorspace.n != 3:
        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
    w, h = pix.width, pix.height
    doc = pymupdf.open()
    x0, y0, x1, y1 = clip or (0, 0, 1, 1)
    cw, ch = w * (x1 - x0), h * (y1 - y0)
    scale = min(1.0, (maxw or cw) / cw)
    pg = doc.new_page(width=cw * scale, height=ch * scale)
    pg.insert_image(pymupdf.Rect(-w * x0 * scale, -h * y0 * scale, w * (1 - x0) * scale, h * (1 - y0) * scale), pixmap=pix)
    out = pg.get_pixmap()
    rel = f'i/{name}.jpg'
    out.save(os.path.join(OUT, rel), jpg_quality=84)
    FILES.append(rel)
    return rel, out.width, out.height


def now(f):
    return os.path.join(NOW, f)


def new(f):
    return os.path.join(IMG, f)


def fig(t, caption, cls=''):
    rel, w, h = t
    return f'<figure class="{cls}"><button type="button" class="zoom" data-src="{rel}" aria-label="放大：{html.escape(caption)}"><img src="{rel}" width="{w}" height="{h}" alt="{html.escape(caption)}" loading="lazy"></button><figcaption>{caption}</figcaption></figure>'


def frame(figs, kind):
    return f'<div class="shots {kind}">' + ''.join(figs) + '</div>'


def item(id_, title, problems, before, after, changes, note=None, size='', order=''):
    p = ''.join(f'<li>{x}</li>' for x in problems)
    c = ''.join(f'<li>{x}</li>' for x in changes)
    n = f'<p class="dev"><b>和定案規範不同的地方</b>　{note}</p>' if note else ''
    return f'''<section class="item" id="{id_}">
<h3><span class="code">{id_}</span>{title}<span class="chips"><span class="chip">工作量 {size}</span><span class="chip">{order}</span></span></h3>
<div class="pair">
<div class="side now"><h4>現況</h4>{before}<ul>{p}</ul></div>
<div class="side new"><h4>建議稿</h4>{after}<ol>{c}</ol></div>
</div>{n}</section>'''


# ───── 圖片 ─────
pg = lambda f: now(f)
items_out = []

items_out.append(item(
    'D1', '個人回饋單（PDF、Word、列印）',
    ['標題出現「回饋<b>回饋</b>單」（問卷名稱以「回饋」結尾時）。',
     '同一組分數畫兩次（表格＋長條圖），長條圖的項目名稱被截成「簡報內容（充實…」。',
     '表格寫「你的平均」，圖例寫「這位同學」。',
     'PDF 的網址出現「fi nal」這種多出來的空隙。',
     '用列印功能時多出一頁只有頁尾的空白頁（無頭 Chromium 實測）。',
     '整張是深藍表格風格，和設計規範定案的暖色回饋單不同。'],
    frame([fig(jpg(pg('pg-out-fb-one-pdf-1.png'), 'n-p-pdf'), 'PDF'),
           fig(jpg(pg('pg-out-fb-one-docx.docx-1.png'), 'n-p-doc'), 'Word'),
           fig(jpg(pg('pg-out-fb-print-2.png'), 'n-p-print'), '列印第 2 頁（空白）'),
           fig(jpg(pg('pg-adv.png'), 'n-p-adv'), '現有「進階版」範本')], 'docs'),
    frame([fig(jpg(new('doc-personal-pins.png'), 'p-personal', 1100), '建議版面（學生版，A4 一頁）', 'big')], 'one'),
    ['標題改「甲小明 同學的回饋單」，不再重複字。',
     '開頭三個數字：總平均與班級差距、最高項目、可以再進步的項目。',
     '表格和長條圖合成一組「對照條」：藍條是同學給的分數、橘線是班級平均、右欄是差距；項目名稱不截斷，黑白列印看數字也讀得懂。',
     '留言改成一則一框，老師的話用綠框，最後給一個可以做的下一步（由最低項目產生，老師可改可刪）。',
     '頁尾固定寫學校、班級、頁次。'],
    '定案稿「個人回饋單學生版」是 2 頁（另有自評對照、小組貢獻）。這版在沒有那些資料時收成 1 頁，有資料才出第 2 頁。教師版同版型，多名次與未審留言；家長版照定案稿，一頁、不含留言原文。', '大', '建議第 2 批'))

items_out.append(item(
    'D2', '班級總表：Word 和 PDF 頁數一致',
    ['35 人時 PDF 2 頁、Word <b>3 頁</b>（Word 的列高比 PDF 高），第 3 頁只剩 4 個人。',
     '只有一張 35 列的表，看不出全班哪一項最弱、誰需要關心。'],
    frame([fig(jpg(pg('pg-out-fb-class-pdf-1.png'), 'n-c-1'), 'PDF 1／2'), fig(jpg(pg('pg-out-fb-class-pdf-2.png'), 'n-c-2'), 'PDF 2／2'),
           fig(jpg(pg('pg-out-fb-class-docx.docx-1.png'), 'n-c-w1'), 'Word 1／3'), fig(jpg(pg('pg-out-fb-class-docx.docx-2.png'), 'n-c-w2'), 'Word 2／3'),
           fig(jpg(pg('pg-out-fb-class-docx.docx-3.png'), 'n-c-w3'), 'Word 3／3')], 'docs land'),
    frame([fig(jpg(new('doc-class.png'), 'p-class', 1400), '建議版面（A4 橫式，固定 2 頁）', 'big')], 'one'),
    ['第 1 頁變摘要：總平均、各項班級平均、分數分布、一句重點。',
     '分布圖讓老師一眼看出多數人落在哪一段。',
     '第 2 頁兩欄排 35 人，綠底標該項最高、橘底標低於班級平均 1 分以上。',
     '在文件裡就指定換頁位置與固定列高，Word 和 PDF 都是 2 頁，不交給 Word 自己決定。超過 36 人時第 3 頁起同樣固定換頁。'],
    '表格字級 9.5～10 pt（規範下限：表格 10、註解 9）。實作時以 Word 實測為準，放不下就改成 3 頁且兩種格式一起改。', '中', '建議第 1 批'))

items_out.append(item(
    'D3', '意見調查統計報告（PDF、Word）',
    ['只有表格，沒有任何圖，也沒有摘要；要自己讀數字找重點。',
     '開放題把 28 則一則一行列出，重複的句子一直重複，佔了一頁多。'],
    frame([fig(jpg(pg('pg-out-op-pdf-1.png'), 'n-o-1'), 'PDF 1／2'), fig(jpg(pg('pg-out-op-pdf-2.png'), 'n-o-2'), 'PDF 2／2'),
           fig(jpg(pg('pg-out-op-word.docx-2.png'), 'n-o-w2'), 'Word 2／2')], 'docs'),
    frame([fig(jpg(new('doc-opinion.png'), 'p-opinion', 900), '建議版面（A4 兩頁）', 'big')], 'one'),
    ['第 1 頁先給 4 個數字與「重點發現」（由統計自動產生，不用 AI）。',
     '量表題用橘到藍的比例條，下面附人數。',
     '單選、複選用橫條，複選寫明比例基準。',
     '開放題把完全相同的句子合併成「× 次數」；完整原文仍在 Excel。',
     '長網址在框內換行，不會超出紙張。'],
    None, '大', '建議第 3 批'))

items_out.append(item(
    'D4', '票選結果（PDF、Word）',
    ['當選人只是一行小字「當選：甲小明」，不適合貼公布欄。', '沒有得票比例，也沒有簽名欄。'],
    frame([fig(jpg(pg('pg-out-vote-pdf-1.png'), 'n-v-1'), 'PDF'), fig(jpg(pg('pg-out-vote-word.docx-1.png'), 'n-v-w'), 'Word')], 'docs'),
    frame([fig(jpg(new('doc-vote.png'), 'p-vote', 900), '公告版', 'big')], 'one'),
    ['當選人放最上面、大字。', '每位候選人有得票長條與百分比；下方寫檢查結果與是否抽籤。', '留導師簽名與公布日期欄。計票明細（含抽籤種子）照定案稿放第 2 頁給老師存查。'],
    None, '中', '建議第 3 批'))

items_out.append(item(
    'D5', 'Excel（班級總表、統計報告、票選）',
    ['意見調查的「開放意見」整張被縮到一頁寬，列印出來看不見字。',
     '各工作表樣式簡單，統計報告與票選沒有大標題，列印出來分不出是哪一份問卷。'],
    frame([fig(jpg(pg('pg-out-fb-class-xlsx.xlsx-1.png'), 'n-x-1'), '班級總表（列印預覽）'), fig(jpg(pg('pg-out-op-excel.xlsx-1.png'), 'n-x-2'), '統計摘要'),
           fig(jpg(pg('pg-out-op-excel.xlsx-3.png'), 'n-x-3'), '開放意見（字縮到看不見）')], 'docs land'),
    frame([fig(jpg(new('doc-xlsx.png'), 'p-xlsx', 1300), '建議版面（示意）', 'big')], 'one'),
    ['每個工作表都有標題列：問卷名稱、筆數、日期。', '工作表固定為「班級總表／逐題統計／留言」，分數格加資料橫條（Excel 原生功能）。', '凍結標題列與姓名欄；留言欄固定寬度自動換行，列印不再整張縮小。'],
    None, '中', '建議第 3 批'))

items_out.append(item(
    'D6', '圖表圖片',
    ['目前下載的是 JPG，圖上沒有題目、問卷名稱與人數，貼到簡報後看不出是什麼。（你說的 PNG，目前程式輸出的是 JPG。）'],
    frame([fig(jpg(pg('out-op-chart.jpg'), 'n-chart'), '現況 JPG', 'big')], 'one'),
    frame([fig(jpg(new('doc-chart.png'), 'p-chart', 1100), '建議 PNG', 'big')], 'one'),
    ['改成 PNG（文字邊緣清楚、兩倍解析度），帶題目、問卷名稱、作答人數、平均與日期。按鈕文字改「下載這張圖表（PNG）」。'],
    None, '小', '建議第 4 批'))

items_out.append(item(
    'D7', '修正：超出右邊界的長字串',
    ['沒有空格的超長英數字串超出頁面右緣：實測字右緣 600.8 pt、頁寬 595.3 pt（虛構壓力測試資料）。字距也被拉開。'],
    frame([fig(jpg(pg('pg-overflow.png'), 'n-over', None, (0, 0, 1, 0.45)), '現況 PDF 第 2 頁（上半）', 'big')], 'one'),
    frame([fig(jpg(new('doc-opinion.png'), 'p-wrap', 900, (0, 0.5, 1, 0.78)), '長網址在框內換行（示意）', 'big')], 'one'),
    ['換行寬度改用「實際畫出來的字寬」計算，PDF 關閉連字。（原因是我從現象推測的，實作時要先量測確認。）',
     '加自動測試：PDF 每個字的右緣都不可超過右邊界；D1 的重複字與列印空白頁一起修。'],
    None, '小', '建議先做（第 0 批）'))

items_ui = []
items_ui.append(item(
    'U1', '首頁',
    ['第一次打開看不出這工具最後會給什麼。', '停用的「開啟試算表」佔一顆大按鈕。', '桌機右欄大片空白；想先試用的人，示範資料藏在教學頁裡。'],
    frame([fig(jpg(pg('desktop-home.png'), 'n-home-d'), '桌機 1280'), fig(jpg(pg('phone-home.png'), 'n-home-p', 640), '手機 390', 'ph')], 'ui'),
    frame([fig(jpg(new('ui-home-desktop.png'), 'p-home-d'), '桌機 1280'), fig(jpg(new('ui-home-phone.png'), 'p-home-p', 640), '手機 390', 'ph')], 'ui'),
    ['整個虛線框是匯入區，主按鈕只有「選擇 Excel 檔」。', '加「用示範資料試一次」。', '停用按鈕改成一句說明。', '三步驟卡與「你會拿到什麼」縮圖：<b>新增內容</b>，不要就拿掉。'],
    '首頁放示範資料和 5.20、5.23（11-01 定案：示範資料<b>只放教學頁</b>）不同，三顆開啟按鈕也收成一顆加文字連結。不同意就拿掉示範鈕、保留三顆，其他照做。（第 1 版這裡寫「規範本來就有」是寫錯了。）', '中', '建議第 4 批'))

items_ui.append(item(
    'U2', '匯入與欄位對應',
    ['11 欄全部一樣大的卡片，手機要捲約兩個畫面才看得完。', '要改用途得按鉛筆再開面板。'],
    frame([fig(jpg(pg('desktop-fb-3map.png'), 'n-map-d'), '桌機 1280'), fig(jpg(pg('phone-fb-3map.png'), 'n-map-p', 640), '手機 390', 'ph')], 'ui'),
    frame([fig(jpg(new('ui-map-desktop.png'), 'p-map-d'), '桌機 1280'), fig(jpg(new('ui-map-phone.png'), 'p-map-p', 640), '手機 390', 'ph')], 'ui'),
    ['只把「請確認」的 5 欄攤開，按鈕寫明「這 5 欄沒問題」。', '量表範圍放到同一張卡頂端。', '用途改下拉直接選；鉛筆仍可改名稱。', '系統有把握的欄位收成一行，需要時展開。'],
    None, '中', '建議第 4 批'))

items_ui.append(item(
    'U3', '統計：報告回饋',
    ['35 條長條顏色一樣、都很長，看不出誰高於班級平均。', '左欄、長條圖、表格是同一批人列三次；表格要橫向捲動。', '「115 則留言沒審」只是一條可關閉的提示，沒有去審稿的按鈕。'],
    frame([fig(jpg(pg('desktop-fb-5stats.png'), 'n-st-d'), '桌機 1280'), fig(jpg(pg('phone-fb-5stats.png'), 'n-st-p', 640), '手機 390', 'ph')], 'ui'),
    frame([fig(jpg(new('ui-stats-fb-desktop.png'), 'p-st-d'), '桌機 1280'), fig(jpg(new('ui-stats-fb-phone.png'), 'p-st-p', 640), '手機 390', 'ph')], 'ui'),
    ['待審稿變成一顆「開始審稿」。', '最上面先回答「全班哪一項最弱」。', '名單、長條、各項分數合成一張表，可搜尋、排序。', '直線是班級平均，低於平均用灰條。', '明顯偏低的分數用文字記號標出。'],
    '5.33 A 定案的是「左欄清單選人＋右側結果」。這版改成一張全班表、點列看個人。', '大', '建議第 5 批'))

items_ui.append(item(
    'U4', '統計：意見調查',
    ['五個數字磚排成 4＋1，有一塊單獨掉到下一行。', '分布全是藍色，和規範的「橘到藍」不同。', '「量表標籤」是一張空白卡；手機上「1 非常不…」被截斷。'],
    frame([fig(jpg(pg('desktop-op-5stats.png'), 'n-op-d'), '桌機 1280'), fig(jpg(pg('phone-op-5stats.png'), 'n-op-p', 640), '手機 390', 'ph')], 'ui'),
    frame([fig(jpg(new('ui-stats-op-desktop.png'), 'p-op-d'), '桌機 1280')], 'ui'),
    ['左欄每題直接帶一個重點數字。', '平均放大，其他四個數字排一列。', '比例條與長條用橘到藍，數字標在旁邊。', '量表標籤、反向題收成一行連結。手機版同結構，標籤不截斷。'],
    None, '中', '建議第 5 批'))

items_ui.append(item(
    'U5', '輸出頁',
    ['下載前看不到成品；範本縮圖太小，還被「範例預覽」蓋住。', '最常做的「全班一次下載」是最下面的次要按鈕；手機要捲很久才到下載，固定列只有「回到統計」。'],
    frame([fig(jpg(pg('desktop-fb-6out.png'), 'n-out-d'), '桌機 1280'), fig(jpg(pg('phone-fb-6out.png'), 'n-out-p', 640), '手機 390', 'ph')], 'ui'),
    frame([fig(jpg(new('ui-output-desktop.png'), 'p-out-d'), '桌機 1280'), fig(jpg(new('ui-output-phone.png'), 'p-out-p', 640), '手機 390', 'ph')], 'ui'),
    ['版型改成兩個有文字說明的選項。', '中間直接是這位同學的實際成品，左右切換逐一檢查。', '主按鈕改「下載全班 35 份」，手機固定在底部。'],
    '5.33 B 定案：主按鈕是單人「下載 Word」、範本是縮圖列。這版改主按鈕與範本呈現方式，需要你同意才改。', '大', '建議第 2 批（和 D1 一起）'))


def crop_top(src, name, px_h, maxw=640):
    p = pymupdf.Pixmap(src)
    return jpg(src, name, maxw, (0, 0, 1, min(1, px_h / p.height)))


items_ui.append(item(
    'U6', '手機頂部提示',
    ['統計頁開頭疊了「已可離線使用」、步驟列、資料夾列、「設定未保存」兩行，844 高的畫面約三分之一沒有內容。'],
    frame([fig(crop_top(pg('phone-op-5stats.png'), 'n-ban', 620), '手機 390（頂部）', 'ph')], 'ui'),
    frame([fig(crop_top(new('ui-stats-fb-phone.png'), 'p-ban', 620), '手機 390（頂部）', 'ph')], 'ui'),
    ['資料夾與未保存合成頂列一顆「尚未保存」，點下去才出現「選擇資料夾／儲存到檔案」。', '「已可離線使用」改成底部短暫訊息，不佔版面。'],
    '5.35（你 11-16 選的方案 A：資料夾細條）和 5.36 #159（不同提醒各自一條）。不想改這兩項，就只做「按鈕與文字排成同一行」。', '小', '建議第 4 批'))


# ───── 第 2 版：其餘頁面 ─────
def shot(dirname, f, name, cap, h=None, cls='', maxw=None):
    src = os.path.join(S, dirname, f)
    t = crop_top(src, name, h, maxw or 640 if cls == 'ph' else maxw or 1280) if h else jpg(src, name, maxw or (640 if cls == 'ph' else None))
    return fig(t, cap, cls)


def mock(name, cap, cls=''):
    return fig(jpg(new(name + '.png'), 'p-' + name, 640 if cls == 'ph' else None), cap, cls)


D, P = '桌機 1280', '手機 390'

items_out.append(item(
    'D8', '選課分組名單：印出來要看得出是哪一課',
    ['各課工作表列印出來沒有課程名稱、沒有標題，印完分不出哪張是哪一課。', '沒有簽到或備註的位置。', '35 人的總表被切成兩頁（31＋4）。'],
    frame([fig(jpg(os.path.join(S, 'now3', 'out-course-0-3.png'), 'n-course-1'), '某一課的工作表'), fig(jpg(os.path.join(S, 'now3', 'out-course-0-1.png'), 'n-course-2'), '總表第 1 頁')], 'docs'),
    frame([fig(jpg(new('doc-course.png'), 'p-course', 794), '分組名單（示意 2 頁）')], 'docs one'),
    ['每課一頁 A4 直式，標題寫課名與人數，下面留「指導老師、上課地點」填寫線。', '多一欄寬的「簽到／備註」。', '總表一頁印完（列印設定：符合寬度、標題列每頁重複）。仍是 Excel 檔，不新增 PDF。'],
    None, '中', '建議第 3 批'))

items_ui.append(item(
    'U7', '審稿：改成獨立的審稿畫面',
    ['審稿擠在統計頁右側的窄欄，手機要滑過分數與圖表才看得到留言。', '看不出全班誰審完、誰還沒。', '常用評語整組展開，比留言本身還佔地方。'],
    frame([shot('now2', 'desktop-x-review.png', 'n-rv-d', D, 1000), shot('now2', 'phone-x-review.png', 'n-rv-p', P, 2400, 'ph')], 'ui'),
    frame([mock('ui-review-desktop', D), mock('ui-review-phone', P, 'ph')], 'ui'),
    ['從統計頁按「開始審稿」（U3 的鈕）進來，整個畫面只做審稿；手機一位學生一頁。', '左欄列出每位學生剩幾則、誰審完，上方有整班進度。', '留言一行一則；沒有提醒詞的可一次採用。', '右欄即時顯示學生會看到的內容。', '「下一位」固定在右下角，桌機可按 Ctrl＋Enter。'],
    '這一項多半是<b>照定案稿做回來</b>（5.9、5.19 本來就是獨立審稿畫面）。手機沿用現在的三顆文字鈕；5.21 曾寫改成圖示鈕、待你確認。', '大', '建議第 2 批'))

items_ui.append(item(
    'U8', '名單與資料檢查',
    ['六項檢查全部正常時，是六條灰底列，看起來像停用。', '名單是一個大空白框，貼完要按「加入名單」才知道讀得對不對。', '主按鈕是「這次先不匯入名單」，像在鼓勵跳過。'],
    frame([shot('now2', 'desktop-x-check.png', 'n-ck-d', '檢查 ' + D), shot('now2', 'desktop-x-roster.png', 'n-ro-d', '名單 ' + D), shot('now2', 'phone-x-check.png', 'n-ck-p', '檢查 ' + P, cls='ph')], 'ui'),
    frame([mock('ui-check-desktop', '檢查（有問題時）' + D), mock('ui-roster-desktop', '名單 ' + D), mock('ui-check-phone', '檢查 ' + P, 'ph')], 'ui'),
    ['檢查：要處理的展開在最上面；通過的收成一張「都通過」。', '名單：「開啟名單檔」當主按鈕，貼上時右邊即時列出讀到的人數與重複。', '名單主按鈕寫出「加入 35 人」，略過降為次按鈕。'],
    None, '中', '建議第 4 批'))

items_ui.append(item(
    'U9', '設定：檔名規則看得到結果',
    ['檔名規則要自己打大括號，打錯了要到下載後才知道。', '三層設定的說明是一段長字。'],
    frame([shot('now2', 'desktop-x-settings.png', 'n-set-d', D), shot('now2', 'phone-x-settings.png', 'n-set-p', P, cls='ph')], 'ui'),
    frame([mock('ui-settings-desktop', D), mock('ui-settings-phone', P, 'ph')], 'ui'),
    ['可用的變數做成按鈕，按一下插入。', '下面即時顯示「檔名會像：1 甲小明.pdf」（定案稿 5.9 本來就有，目前沒做）。', '「全域／問卷類型／這次」三顆分段收成右上角一個「套用到」選單。'],
    '第 3 點和 5.9「三層分段、每項標出值來自哪一層」不同；不同意就保留分段，只做 1、2。', '小', '建議第 5 批'))

items_ui.append(item(
    'U10', '手機：教學與快速範本',
    ['教學頁在手機是很長的一頁，兩種做法的步驟接在一起，容易看錯條。', '快速範本選了情境，題目與「複製」出現在六張卡片下面，看起來像沒反應。'],
    frame([shot('now2', 'phone-x-guide.png', 'n-gd-p', '教學（只截前段）', 2400, 'ph'), shot('now2', 'phone-x-quick.png', 'n-qk-p', '快速範本', 2400, 'ph')], 'ui'),
    frame([mock('ui-guide-phone', '教學', 'ph'), mock('ui-quick-phone', '快速範本', 'ph')], 'ui'),
    ['教學：先選做法（手機建議「下載檔案再匯入」）。', '教學：一次只看一步，其他段落收合。圖解沿用現有的。', '快速範本：題目直接展開在選中的卡片裡。', '快速範本：「複製題目清單」緊跟在題目下面。桌機版面不改。'],
    '和 5.31「兩條並列流程」不同：手機改成二選一、分步顯示；桌機不變。', '中', '建議第 5 批'))

items_ui.append(item(
    'U11', '範本庫：縮圖看得清楚',
    ['縮圖只佔灰框中間一小塊，看不出版面差別。', '「班級總表」的縮圖幾乎是空白。', '「建立新範本」看起來像停用。'],
    frame([shot('now2', 'desktop-x-library.png', 'n-lb-d', D), shot('now2', 'phone-x-library.png', 'n-lb-p', P, cls='ph')], 'ui'),
    frame([mock('ui-library-desktop', D), mock('ui-library-phone', P, 'ph')], 'ui'),
    ['縮圖放滿卡片寬度、用示範資料填滿，並寫出直橫向、頁數、給誰；多一顆「放大看」（<b>新增功能</b>）。', '「建立新範本」改成看得出可按的樣子。範本編輯器這次沒有截到，不提修改。'],
    None, '小', '建議第 5 批'))

items_ui.append(item(
    'U12', '選課：名額與分配（手機）',
    ['抽籤編號、五張課程卡、待安排、規則、紀錄一路往下排，第一屏只看得到兩三門課。'],
    frame([shot('now3', 'phone-x-course-result.png', 'n-cr-p', P, cls='ph'), shot('now3', 'desktop-x-course-result.png', 'n-cr-d', D + '（不改）')], 'ui'),
    frame([mock('ui-course-phone', P, 'ph')], 'ui'),
    ['五門課收成一張清單，每課兩行，第一屏看得完。', '抽籤編號、規則、分配紀錄收在下面一格，要看再展開。'],
    '和 5.27 的順序不同（種子列原本在課程上面）；待安排 0 人時只保留上面的數字，不另列一條。', '小', '建議第 5 批'))

# ───── 量表元件 ─────
for f in ('scale-phone', 'scale-desktop'):
    pass
scale = f'''<section class="item" id="S1"><h3><span class="code">S1</span>自訂量表範圍（PR 372 草稿，等你看）<span class="chips"><span class="chip">已做好草稿</span></span></h3>
<p>欄位對應的「量表範圍」可以自己填最低分與最高分。下面是草稿分支 <code>claude/feature-leftovers-scale</code> 的實機截圖，同意就併入。</p>
<div class="shots ui">{fig(jpg(os.path.join(IMG, 'scale-desktop.png'), 's-d'), '桌機 1280')}{fig(jpg(os.path.join(IMG, 'scale-phone.png'), 's-p', 390), '手機 390', 'ph')}</div>
<p class="dev"><b>和 U2 的關係</b>　U2 把量表範圍移到卡片頂端，這個元件跟著移過去，功能不變。</p></section>'''

rows = [
    ('D7', '修超出邊界、標題重複、列印空白頁', 'export/pdf、layout、model、print', '小', '0'),
    ('D2', '班級總表固定頁數（Word＝PDF）', 'export/templates、docx、pdf', '中', '1'),
    ('D1', '個人回饋單新版面（含暖色主題）', 'export/*、editor/builtin', '大', '2'),
    ('U5', '輸出頁：成品預覽、全班下載為主', 'views/output/*、OutputView', '大', '2'),
    ('D3', '意見調查報告：摘要、圖、留言合併', 'app/output、export/*', '大', '3'),
    ('D4', '票選公告版', 'app/output、export/*', '中', '3'),
    ('D5', 'Excel 版面', 'export/xlsx', '中', '3'),
    ('D6', '圖表下載改 PNG 加標題', 'ui/chart-png、ChartFigure', '小', '4'),
    ('U1', '首頁', 'views/Home', '中', '4'),
    ('U2', '欄位對應', 'views/MappingView、MappingParts', '中', '4'),
    ('U6', '手機頂部提示合併', 'parts/Chrome、SaveBanners', '小', '4'),
    ('U3', '統計：報告回饋', 'views/stats/FeedbackMain、chart-svg', '大', '5'),
    ('U4', '統計：意見調查', 'views/stats/QuestionMain', '中', '5'),
    ('D8', '選課分組名單列印版面', 'export/xlsx、views/CourseOutput', '中', '3'),
    ('U7', '審稿獨立畫面（回到定案稿）', 'views/ReviewParts、StatsView', '大', '2'),
    ('U8', '名單與資料檢查', 'views/RosterView、CheckView', '中', '4'),
    ('U9', '設定：檔名預覽與變數按鈕', 'views/SettingsPage', '小', '5'),
    ('U10', '手機教學與快速範本', 'ui/guide', '中', '5'),
    ('U11', '範本庫縮圖', '範本庫、縮圖元件', '小', '5'),
    ('U12', '選課手機版名額與分配', 'views/CourseView', '小', '5'),
    ('S1', '自訂量表（草稿已完成）', 'PR 372', '小', '隨時'),
]
table = '<div class="tw"><table><thead><tr><th>編號</th><th>項目</th><th>影響範圍</th><th>工作量</th><th>先後</th></tr></thead><tbody>' + ''.join(
    f'<tr><td><a href="#{r[0]}">{r[0]}</a></td><td>{r[1]}</td><td class="f">{r[2]}</td><td>{r[3]}</td><td>{r[4]}</td></tr>' for r in rows) + '</tbody></table></div>'

page = f'''<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>問卷小幫手改版稿</title>
<meta name="claude:search" content="問卷回饋小幫手的版面改版設計稿，現況截圖與建議版面並排。包含輸出檔（PDF、Word、Excel、圖表）與主要畫面的桌機、手機版。可逐項回覆要或不要。資料全部虛構。">
<style>
:root{{--paper:#f4f5f7;--card:#fff;--sunk:#eceef2;--ink:#14171f;--ink2:#444b5a;--line:#cfd3dc;--soft:#e3e6ec;--accent:#2554d8;--aink:#1b3fa6;--asoft:#e7edff;--warn:#7a4f00;--wsoft:#fdf0d0;--mat:#c9ccd4;--font:"Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif}}
@media (prefers-color-scheme:dark){{:root:not([data-theme="light"]){{--paper:#0e1014;--card:#171a20;--sunk:#0b0c10;--ink:#eceef3;--ink2:#b9bfcc;--line:#2b303a;--soft:#20242c;--accent:#3d68f0;--aink:#9db8ff;--asoft:#1a2850;--warn:#f2c35c;--wsoft:#2e2410;--mat:#2b303a;color-scheme:dark}}}}
:root[data-theme="dark"]{{--paper:#0e1014;--card:#171a20;--sunk:#0b0c10;--ink:#eceef3;--ink2:#b9bfcc;--line:#2b303a;--soft:#20242c;--accent:#3d68f0;--aink:#9db8ff;--asoft:#1a2850;--warn:#f2c35c;--wsoft:#2e2410;--mat:#2b303a;color-scheme:dark}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 var(--font)}}
.wrap{{max-width:1240px;margin:0 auto;padding:20px 16px 60px}}
h1{{font-size:26px;line-height:1.3;margin:0 0 4px}}
h2{{font-size:21px;margin:36px 0 4px;padding-top:12px;border-top:2px solid var(--ink)}}
h3{{font-size:18px;margin:0 0 10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}}
h4{{font-size:14px;margin:0 0 8px;color:var(--ink2)}}
a{{color:var(--aink)}}
.lead{{color:var(--ink2);margin:0;max-width:68ch}}
nav{{position:sticky;top:0;z-index:4;background:var(--paper);display:flex;gap:6px;overflow-x:auto;padding:8px 0;border-bottom:1px solid var(--soft)}}
nav a{{white-space:nowrap;min-height:44px;display:flex;align-items:center;padding:0 12px;border:1px solid var(--line);border-radius:999px;background:var(--card);text-decoration:none;font-weight:700;font-size:14px}}
.item{{background:var(--card);border:1px solid var(--soft);border-radius:12px;padding:16px;margin-top:16px;scroll-margin-top:64px}}
.code{{background:var(--accent);color:#fff;border-radius:8px;padding:2px 10px;font-size:15px;font-variant-numeric:tabular-nums}}
.chips{{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}}
.chip{{font-size:12px;background:var(--sunk);color:var(--ink2);border-radius:6px;padding:2px 8px}}
.pair{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}}
.side{{min-width:0}}
.side.now h4{{color:var(--warn)}} .side.new h4{{color:var(--aink)}}
.side ul,.side ol{{font-size:14px;padding-left:20px;margin:10px 0 0}}
.side li{{margin-bottom:4px}}
.shots{{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-start;background:var(--mat);border-radius:8px;padding:10px;max-height:640px;overflow:auto}}
figure{{margin:0;min-width:0}}
.shots.docs figure{{flex:1 1 calc(50% - 10px);max-width:calc(50% - 5px)}}
.shots.one figure{{flex:1 1 100%}}
.shots.ui figure{{flex:1 1 100%}}
.shots.ui figure.ph{{flex:0 1 250px;margin:0 auto}}
.zoom{{display:block;width:100%;padding:0;border:0;background:none;cursor:zoom-in}}
.zoom:focus-visible{{outline:3px solid var(--accent);outline-offset:2px}}
img{{display:block;width:100%;height:auto;border-radius:3px}}
figcaption{{font-size:12px;color:var(--ink);text-align:center;padding-top:2px}}
.dev{{background:var(--wsoft);border-radius:8px;padding:10px 12px;font-size:14px;margin:12px 0 0}}
.dev b{{color:var(--warn)}}
.tw{{overflow-x:auto;background:var(--card);border:1px solid var(--soft);border-radius:12px;margin-top:12px}}
table{{border-collapse:collapse;width:100%;font-size:14px;min-width:600px}}
th,td{{text-align:left;padding:8px 12px;border-bottom:1px solid var(--soft)}}
td.f{{font-size:12px;color:var(--ink2);font-family:ui-monospace,Consolas,monospace}}
dialog{{border:0;padding:0;width:100vw;max-width:100vw;height:100vh;max-height:100vh;background:rgba(12,14,20,.92);overflow:auto}}
dialog img{{width:auto;max-width:none;margin:56px auto 24px}}
dialog img.fit{{max-width:calc(100vw - 24px)}}
dialog button{{position:fixed;top:8px;height:44px;border-radius:8px;border:1px solid #fff;background:#14171f;color:#fff;padding:0 16px;font:700 15px var(--font);cursor:pointer}}
#x{{right:10px}} #z{{left:10px}}
@media (max-width:860px){{.pair{{grid-template-columns:1fr}} .shots{{max-height:520px}} .chips{{margin-left:0}}}}
</style>
</head>
<body>
<div class="wrap">
<h1>問卷回饋小幫手：版面改版稿（第 2 版）</h1>
<p class="lead">2026-12-24。左邊是最新程式（main 50776fd）用虛構資料實際跑出來的畫面與檔案，右邊是建議稿。<b>程式還沒有改</b>。回覆時在頁面上留言，或直接說編號，例如「D2、D7 要；U5 不要」。建議稿上的粉紅圓點對應下方編號說明，實際版面沒有圓點。點圖可放大。</p>
<nav aria-label="章節"><a href="#out">一、輸出檔</a><a href="#ui">二、畫面</a><a href="#sum">三、總表</a><a href="#S1">四、量表元件</a></nav>
<h2 id="out">一、輸出檔</h2>
<p class="lead">設計規範早就定了暖色的回饋單版面（docs/design/mockups 的輸出稿），但程式目前輸出的是深藍色的簡單表格。D1～D5 的主要工作就是把那套版面做出來；D8 是選課名單。</p>
{''.join(items_out)}
<h2 id="ui">二、畫面</h2>
<p class="lead">沿用既有顏色、字型與元件，只調結構與順序。第 2 版補上 D8 與 U7～U12；範本編輯器這次沒有截到。</p>
{''.join(items_ui)}
<h2 id="sum">三、總表</h2>
<p class="lead">先後數字小的先做。D7 是錯誤修正，建議不論其他項目要不要都先做。建議稿都用現有技術：PDF 與 Word 由程式產生，沒有新套件、不需費用。Word 沒有圓角與漸層，比例條以圖片放入。</p>
{table}
<h2>四、量表元件</h2>
{scale}
</div>
<dialog id="dlg" aria-label="放大圖片"><button type="button" id="z">符合寬度／原尺寸</button><button type="button" id="x">關閉</button><img id="big" class="fit" alt=""></dialog>
<script>
const d=document.getElementById('dlg'),b=document.getElementById('big');
document.querySelectorAll('.zoom').forEach(z=>z.addEventListener('click',()=>{{b.src=z.dataset.src;b.alt=z.getAttribute('aria-label');b.className='fit';d.showModal();}}));
document.getElementById('x').addEventListener('click',()=>d.close());
document.getElementById('z').addEventListener('click',()=>b.classList.toggle('fit'));
d.addEventListener('click',e=>{{if(e.target===d)d.close();}});
</script>
</body>
</html>'''
open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8').write(page)
total = sum(os.path.getsize(os.path.join(OUT, f)) for f in set(FILES))
print(len(set(FILES)), 'images', round(total / 1e6, 2), 'MB')
import json
json.dump([{'as': 'index.html', 'path': os.path.join(OUT, 'index.html')}] + [{'as': f, 'path': os.path.join(OUT, f)} for f in sorted(set(FILES))], open(os.path.join(S, 'files.json'), 'w', encoding='utf-8'), ensure_ascii=False)
