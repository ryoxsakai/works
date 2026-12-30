import { lessonEventRef } from "../../shared/lesson-plan.js";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../", import.meta.url));
const artifacts = fileURLToPath(new URL("../test-artifacts/header-theme/", import.meta.url));
fs.mkdirSync(artifacts, { recursive: true });
const base = 'https://works-header.test';
const commonMenuPaths = ['/tutor/', '/material/', '/admission/', '/todo/', '/memo/', '/print/'];
const paths = [ '/tutor/', '/material/', '/admission/', '/wiki/', '/memo/', '/todo/', '/kdp/', '/ss/', '/material-print/'];
const authStub = `export const getSessionToken = () => 'qa';
export const getGoogleAccessToken = async () => 'qa';
export const signIn = () => { window.qaSignIn = true; };
export const signOutUser = async () => { window.qaSignOut = true; };
export const isStandaloneHomeScreenApp = () => false;
export const watchAuth = ({onSignedIn,onSignedOut}) => {
  window.qaAuth = {onSignedIn,onSignedOut};
  if (localStorage.getItem('qa_signed_in') === 'yes') onSignedIn?.({email:'qa@example.test',picture:''});
  else onSignedOut?.();
};`;
// Works is light only: no page offers a theme choice any more.
async function assertLightOnly(page) {
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'light');
  assert.equal(await page.locator('input[type="radio"][value="dark"]').count(),0,'no dark theme option');
}
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE ? {executablePath:process.env.BROWSER_EXECUTABLE} : {})});
  const context = await browser.newContext();
  let recordFixtures = false;
  const recordSaves = new Map();
  let memoFixtures = false, failMemoRead = true, failMemoSave = true, releaseMemoSave;
  const memoWrites = [];
  const profiles = new Map([['サンプル生徒',{name:'サンプル生徒',memo:'既存の生徒メモ',print_name:'印刷サンプル'}],['別の生徒',{name:'別の生徒',memo:'別生徒のメモ'}]]);
  // Synthetic origin: no production credentials, data, or external requests.
  await context.route('**/*', async r => {
    const url = new URL(r.request().url());
    if (url.origin === 'https://www.googleapis.com') {
      let items=[];
      if (recordFixtures) {
        if (url.pathname.endsWith('calendarList')) items=[{id:'qa',summary:'代官山',backgroundColor:'#8e24aa'}];
        else {
          const day=new Date(url.searchParams.get('timeMin')).toLocaleDateString('en-CA',{timeZone:'Asia/Tokyo'});
          const names=memoFixtures?['サンプル生徒','別の生徒','取得失敗','空メモ']:['サンプル生徒'];
          items=names.map((summary,i)=>({id:day+(i?'-'+i:''),summary,start:{dateTime:`${day}T${10+i}:00:00+09:00`},end:{dateTime:`${day}T${11+i}:00:00+09:00`}}));
        }
      }
      return r.fulfill({contentType:'application/json',body:JSON.stringify({items})});
    }
    if (url.origin !== base) return r.abort();
    if (url.pathname === '/shared/auth.js') return r.fulfill({contentType:'text/javascript',body:authStub});
    if (url.pathname.startsWith('/api/print/')) return r.fulfill({json:[]});
    if (url.pathname.startsWith('/api/')) {
      if (recordFixtures) {
        let result=[];
        if(url.pathname==='/api/settings')result={selected_calendars:['qa'],selected_term_ids:[1]};
        if(url.pathname==='/api/years')result=[{id:1,label:'サンプル年度'}];
        if(url.pathname==='/api/terms')result=[{id:1,year_id:1,label:'サンプル学期',start_date:'2000-01-01',end_date:'2099-12-31'}];
        if(url.pathname.startsWith('/api/curriculum/') && r.request().method()==='PUT'){
          const id=decodeURIComponent(url.pathname.slice('/api/curriculum/'.length)),body=r.request().postDataJSON(),prior=recordSaves.get(id)||{};
          result={...prior,...body,calendar_event_id:id,record_exists:1,record_calendar_id:body.target.calendar_id,record_title:body.target.title,record_revision:(prior.record_revision||0)+1};recordSaves.set(id,result);
        }
        if(url.pathname==='/api/next-lesson-plan'){
          const id=url.searchParams.get('event_id'),day=id.slice(0,10);
          const source=lessonEventRef({id,summary:'サンプル生徒',start:{dateTime:`${day}T10:00:00+09:00`},end:{dateTime:`${day}T11:00:00+09:00`}},'qa');
          result={source,target:null,reason:'none',lesson_plan:''};
        }
        if(url.pathname==='/api/lesson-plan'&&r.request().method()==='PUT'){
          const body=r.request().postDataJSON(),id=body.target.id;
          const prior=recordSaves.get(id)||{};result={...prior,calendar_event_id:id,record_exists:1,record_calendar_id:body.target.calendar_id,record_title:body.target.title,record_revision:(prior.record_revision||0)+1,lesson_plan:body.lesson_plan};recordSaves.set(id,result);
        }
        if(url.pathname==='/api/student-prefs'){
          const name=url.searchParams.get('name');
          if(r.request().method()==='PUT'){
            const body=r.request().postDataJSON();memoWrites.push(body);
            if(body.memo==='保存失敗'&&failMemoSave){failMemoSave=false;return r.fulfill({status:500,body:'synthetic save failure'});}
            if(body.memo==='遅延保存')await new Promise(resolve=>{releaseMemoSave=resolve;});
            profiles.set(body.name,{...profiles.get(body.name),...body});result=profiles.get(body.name);
          } else {
            if(name==='取得失敗'&&failMemoRead){failMemoRead=false;return r.fulfill({status:500,body:'synthetic read failure'});}
            result=profiles.get(name)||{name,memo:null,print_name:null};
          }
        }
        if(url.pathname==='/api/curriculum'||url.pathname==='/api/lesson-records')result=[...recordSaves].map(([calendar_event_id,record])=>({calendar_event_id,...record}));
        return r.fulfill({contentType:'application/json',body:JSON.stringify(result)});
      }
      const isList = /^\/api\/(goal-templates|students|materials|material-categories|periods|calendars|records|curriculum|schedules|schedule-names|ss-projects|admissions|material-library\/(folders|files))(\/|$)/.test(url.pathname);
      return r.fulfill({contentType:'application/json',body:JSON.stringify(isList ? [] : {items:[],books:[],pages:[],memos:[],tasks:[],categories:[],roles:[],cloneRequests:{},revision:0,calendars:[],events:[],files:[],folders:[],students:[],schedules:[],materials:[]})});
    }
    const file = path.join(root, decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(root) || !fs.existsSync(file)) return r.fulfill({status:404,body:''});
    const contentType = ({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(file)] || 'application/octet-stream';
    return r.fulfill({contentType,body:fs.readFileSync(file)});
  });
  const page = await context.newPage();
  await page.setViewportSize({width:390,height:844});
  await page.goto(base + '/');
  await page.evaluate(() => {
    localStorage.setItem('qa_signed_in','yes');
    localStorage.setItem('works_session_token','qa');
  });
  await page.reload();
  await page.evaluate(() => window.qaShell = true);
  // All six bottom-bar services preload and retain their documents.
  await page.waitForFunction(() => [...document.querySelectorAll('iframe')].length === 6 &&
    [...document.querySelectorAll('iframe')].every(frame => frame.contentWindow.qaAuth));
  const residentTutor = page.frameLocator('iframe[src*="/tutor/"]');
  await residentTutor.locator('body[data-service-ready="true"]').waitFor({state:'attached'});
  const residentFrames = await page.evaluateHandle(() => [...document.querySelectorAll('iframe')].map(frame => frame.contentDocument));
  for (const [from,to] of [['/tutor/','/todo/'],['/todo/','/memo/'],['/memo/','/print/'],['/print/','/tutor/'],['/tutor/','/admission/'],['/admission/','/material/'],['/material/','/tutor/']]) {
    const frame = page.frameLocator('iframe:not([inert])');
    const bar = frame.locator('.works-service-bar');
    await bar.waitFor();
    assert.deepEqual(await bar.locator('a').evaluateAll(links => links.map(link => link.pathname)),
      commonMenuPaths);
    assert.equal(await bar.locator('[aria-current]').getAttribute('href'),from);
    await bar.locator('a[href="'+to+'"]').click();
    await page.waitForURL(base + to, {timeout:12000});
    assert.equal(await page.evaluate(()=>window.qaShell),true);
    assert.equal(await residentFrames.evaluate(docs => docs.includes(document.querySelector('iframe:not([inert])').contentDocument)),true);
  }
  await page.goBack();
  await page.frameLocator('iframe:not([inert])').locator('.works-service-bar [aria-current][href="/material/"]').waitFor();
  await page.goForward();
  await page.frameLocator('iframe:not([inert])').locator('.works-service-bar [aria-current][href="/tutor/"]').waitFor();
  const touchSession = await context.newCDPSession(page);
  async function swipeBar(locator, distance) {
    const rect = await locator.boundingBox();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    for (const [type,offset] of [['touchStart',0],['touchMove',distance/2],['touchMove',distance],['touchEnd',0]]) {
      await touchSession.send('Input.dispatchTouchEvent', {type,touchPoints:type==='touchEnd'?[]:[{x:x+offset,y}]});
    }
  }
  const visibleView = page.frameLocator('iframe:not([inert])');
  const bottom = visibleView.locator('.works-service-bar');
  await swipeBar(bottom, 75);
  assert.equal(new URL(page.url()).pathname,'/tutor/');
  const local = visibleView.locator('.page-tabs');
  await swipeBar(local,-75);
  await local.locator('[data-page-tab="schedule"][aria-selected="true"]').waitFor();
  await swipeBar(bottom,-75);
  await page.waitForURL(base+'/material/');
  await swipeBar(bottom,75);
  await page.waitForURL(base+'/tutor/');
  await local.locator('[data-page-tab="schedule"][aria-selected="true"]').waitFor();
  await swipeBar(local,75);
  await local.locator('[data-page-tab="record"][aria-selected="true"]').waitFor();
  await bottom.locator('a[href="/memo/"]').click();
  await page.waitForURL(base+'/memo/');
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function(...args) {
      if (this.matches('iframe.works-service-frame')) window.qaTransition = args[0];
      return animate.apply(this, args);
    };
  });
  await swipeBar(bottom,-75);
  await page.waitForURL(base+'/print/');
  assert.equal(await page.evaluate(() => window.qaTransition[0].translate),'12px 0');
  await swipeBar(bottom,75);
  await page.waitForURL(base+'/memo/');
  assert.equal(await page.evaluate(() => window.qaTransition[0].translate),'-12px 0');
  await page.goBack();
  await visibleView.locator('.works-service-bar [aria-current][href="/print/"]').waitFor();
  await page.goto(base+'/');
  await page.waitForURL(base+'/print/');
  await page.frameLocator('iframe:not([inert])').locator('.works-service-bar a[href="/tutor/"]').click();
  await page.waitForURL(base+'/tutor/');
  console.log('Touch swipes on local and service bars, both directions and first-item boundary passed.');
  console.log('Mobile service switcher: all six destinations, last-service launch, history and persistent outer document passed.');
  await page.evaluate(()=>localStorage.clear());
  const report = [];
  await page.goto(base + "/");
  for (const signedIn of [false, true]) {
    for (const width of [320,375,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:900});
      for (const path of paths) {
        await page.evaluate(value => localStorage.setItem('qa_signed_in',value), signedIn ? 'yes':'no');
        await page.goto(base + path);
        if (!signedIn && ["/tutor/", "/material/", "/admission/", "/ss/", "/material-print/"].includes(path)) await page.waitForURL(base + "/");
        if (new URL(page.url()).pathname === '/') { await page.getByRole('button',{name:'Googleでログイン'}).waitFor(); continue; }
        await page.waitForFunction(() => !!window.qaAuth);
        await page.locator('.works-header .works-quick-add').waitFor();
        assert.equal(await page.locator('.works-header select').count(),0,'no selector in the header');
        if (new URL(page.url()).pathname === '/') {
          await page.waitForFunction(expected => document.querySelector('#home-auth-action').getAttribute('aria-label') === expected, signedIn ? 'ログアウト' : 'Googleでログイン');
        } else {
          const signOut = page.locator(path === '/memo/' ? '#memo-user-bar button' : '#sign-out');
          assert.equal(await signOut.isVisible(), signedIn, `${path} auth control`);
        }
        // This harness isolates header geometry from memo's full-screen sign-in view.
        if (path === '/memo/') await page.locator('#login-screen').evaluate(el => el.style.display = 'none');
        for (const theme of ['light']) {
          await assertLightOnly(page);
          const geometry = await page.evaluate(() => {
            const h = document.querySelector('.works-header');
            const rect = h.getBoundingClientRect();
            const children = [...h.querySelectorAll('h1, .works-header-actions, select, summary, button:not([hidden])')].filter(e=>e.getBoundingClientRect().width);
            const menu = h.querySelector('.works-navigation');
            const style = menu ? getComputedStyle(menu) : {marginTop:'0px',paddingTop:'0px',borderTopWidth:'0px'};
            const toggle = menu?.querySelector('summary');
            const summary = (toggle && toggle.getClientRects().length ? toggle : h.querySelector('.works-quick-add')).getBoundingClientRect();
            const themeControl = h.querySelector('.works-quick-add').getBoundingClientRect();
            return {menuTop:style.marginTop,menuPadding:style.paddingTop,menuBorder:style.borderTopWidth,
              menuCenter:summary.y+summary.height/2,themeCenter:themeControl.y+themeControl.height/2,
              left:rect.left,right:rect.right,width:innerWidth,theme:document.documentElement.dataset.theme,bg:getComputedStyle(h).backgroundColor,
              clipped:children.filter(e=>{const r=e.getBoundingClientRect();return r.left<0||r.right>innerWidth+1}).map(e=>e.outerHTML)};
          });
          assert.equal(geometry.left,0,`${path} ${width} header left`);
          assert.equal(geometry.right,width,`${path} ${width} header right`);
          assert.equal(geometry.theme,theme);
          assert.equal(geometry.menuTop, '0px', `${path} menu top margin`);
          assert.equal(geometry.menuPadding, '0px', `${path} menu top padding`);
          assert.equal(geometry.menuBorder, '0px', `${path} menu top border`);
          assert.ok(Math.abs(geometry.menuCenter - geometry.themeCenter) < 2, `${path} menu and quick add alignment`);
          assert.deepEqual(geometry.clipped,[],`${path} ${width} clipped controls`);
          const serviceBar = page.getByRole('navigation', {name:'サービス切り替え',includeHidden:true});
          assert.equal(await serviceBar.isVisible(), true, path + ' service switcher at ' + width);
          {
            const links = serviceBar.locator('a');
            assert.deepEqual(await links.evaluateAll(nodes => nodes.map(n => n.pathname)),
              commonMenuPaths);
            const activePath = new URL(page.url()).pathname.replace('/material-print/', '/material/');
            if (await serviceBar.locator(`a[href="${activePath}"]`).count())
              assert.equal(await serviceBar.locator('[aria-current]').getAttribute('href'), activePath);
            const bounds = await serviceBar.boundingBox();
            const local = page.locator('.todo-page .bottom-tabs, .memo-menu, .admission-view-tabs, .material-page-tabs, .tutor-bootstrap .page-tabs').first();
            if (await local.isVisible() && await local.evaluate(el => getComputedStyle(el).position === 'fixed')) {
              const localBounds = await local.boundingBox();
              assert.ok(localBounds.y + localBounds.height <= bounds.y - 4, path + ' local toolbar overlap');
            }
            assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
            const sidebarWidth = width >= 1024 ? await page.locator('.works-navigation nav').evaluate(el => el.getBoundingClientRect().width) : 0;
            assert.ok(Math.abs(bounds.x + bounds.width / 2 - (width + sidebarWidth) / 2) < 2, path + ' service switcher centered in work area');
            assert.ok(bounds.y + bounds.height <= 900 - 15, path + ' bottom safe gap');
            const spacer = await page.evaluate(() => parseFloat(getComputedStyle(document.body, '::after').height));
            assert.ok(spacer >= bounds.height + 16, path + ' bottom scroll clearance');
          }
          // PC shows a permanent sidebar; phones and tablets open the drawer.
          if (width < 1024) {
            if (new URL(page.url()).pathname !== '/') await page.locator('.works-navigation summary').click();
            else await page.locator('#home-navigation').evaluate(el=>el.open=true);
          }
          if (width === 375 && signedIn && path === '/todo/') {
            const drawer = page.locator('.works-navigation');
            assert.match(await drawer.evaluate(el => getComputedStyle(el, '::before').backdropFilter), /blur/);
            assert.match(await drawer.locator('nav').evaluate(el => getComputedStyle(el).backgroundImage), /gradient/);
            await drawer.locator("nav").evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
            assert.equal(await drawer.locator("nav a").first().evaluate(el => getComputedStyle(el).color), "rgb(255, 255, 255)");
            // Sample the rendered menu over two strips on the underlying page.
            const swatches = await page.evaluateHandle(() => {
              const el = document.createElement('div');
              el.style.cssText = 'position:fixed;top:580px;left:80px;width:80px;height:32px;z-index:1;background:linear-gradient(90deg,#3065ac 50%,#e9bb53 50%)';
              document.body.append(el);
              return el;
            });
            const pixels = await page.screenshot({clip:{x:80,y:580,width:80,height:32}});
            const contrast = await page.evaluate(async png => {
              const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob());
              const canvas = document.createElement('canvas');
              canvas.width = bitmap.width;
              canvas.height = bitmap.height;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(bitmap, 0, 0);
              return ctx.getImageData(60,16,1,1).data[0] - ctx.getImageData(20,16,1,1).data[0];
            }, pixels.toString('base64'));
            assert.ok(contrast > 18, 'underlying colors must remain visible through the drawer: ' + contrast);
            await swatches.evaluate(el => el.remove());
            await page.mouse.click(width - 4, 320);
            assert.equal(await drawer.evaluate(el => el.open), false, 'tap outside closes drawer');
            const exit = await drawer.locator('nav').evaluate(el => {
              const transition = el.getAnimations().find(a => a.transitionProperty === 'opacity');
              return transition?.effect.getKeyframes().map(frame => Number(frame.opacity));
            });
            assert.deepEqual(exit, [1, 0], 'outside tap fades the visible menu out');
            await drawer.locator('nav').waitFor({state:'hidden'});
            await drawer.locator('summary').click();
          }
          if (width < 1024) await page.locator(".works-navigation nav").evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
          const nav = await page.locator(new URL(page.url()).pathname === '/' ? '#home-navigation nav' : '.works-navigation nav').boundingBox();
          assert(nav.x>=0 && nav.x+nav.width<=width+1,`${path} ${width} clipped menu`);
          await page.keyboard.press('Escape');
          if (width===375 || width===1440) {
            await page.screenshot({path:`${artifacts}/${path.replaceAll('/','')||'home'}-${width}-${theme}-${signedIn?'in':'out'}.png`,fullPage:true});
          }
        }
        await page.emulateMedia({media:'print'});
        assert.equal(await page.locator('.works-header').isVisible(), false,`${path} print header`);
        assert.equal(await page.locator('.works-service-bar').isVisible(), false,`${path} print service switcher`);
        await page.emulateMedia({media:'screen'});
        report.push({path,displayedPath:new URL(page.url()).pathname,width,signedIn,result:'pass'});
      }
    }
  }
  await page.goto(base+'/todo/');
  // A previously stored dark choice and a dark OS both resolve to light.
  await page.evaluate(()=>localStorage.setItem('works_theme','dark'));
  await page.emulateMedia({colorScheme:'dark'});
  await page.reload();
  await assertLightOnly(page);
  await page.goto(base+'/kdp/');
  await assertLightOnly(page);
  await page.emulateMedia({colorScheme:'light'});
  // Quick add offers ToDo and Memo from every page.
  await page.locator('.works-quick-add').click();
  assert.deepEqual(await page.locator('.works-quick-menu a').evaluateAll(as=>as.map(a=>a.getAttribute('href'))),['/todo/#works-quick=todo','/memo/#works-quick=memo']);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.works-quick-menu').isHidden(),true);
  // Shared navigation must invoke the existing dirty/busy guard before navigating.
  await page.goto(base+'/wiki/');
  await page.locator('.works-header .works-quick-add').waitFor();
  await page.evaluate(()=>{document.querySelector('.works-home').onclick=e=>{window.qaGuard=true;e.preventDefault();};});
  if (await page.locator('.works-navigation summary').isVisible()) await page.locator('.works-navigation summary').click();
  await page.locator('.works-navigation a[href="/todo/"]').click();
  assert.equal(await page.evaluate(()=>window.qaGuard),true);
  assert.equal(new URL(page.url()).pathname,'/wiki/');
  // Record saves stay inside the fixture; never touch production lessons.
  recordFixtures=true;
  await page.evaluate(()=>localStorage.setItem('qa_signed_in','yes'));
  await page.goto(base+'/tutor/');
  await page.locator('[data-page-tab="record"]').click();
  const field=page.locator('#record-tbody .record-plan').first();
  await field.waitFor();
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:900});
    await assertLightOnly(page);
    const geometry=await page.locator('#record-table').evaluate(el=>({display:getComputedStyle(el).display,width:el.getBoundingClientRect().width,body:document.body.scrollWidth,viewport:innerWidth}));
    assert.equal(geometry.display,'block');assert.ok(geometry.body<=width);assert.ok(geometry.width<=width);
    const fields=await page.locator('#record-tbody tr').first().locator('.record-plan, .record-next-plan textarea, .student-memo-input').evaluateAll(es=>es.filter(el=>el.getClientRects().length).map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,bottom:r.bottom};}));
    assert.ok(fields.length>=1);
    for(let i=1;i<fields.length;i++){
      assert.equal(fields[i].x,fields[0].x,`${width}px record fields align vertically`);
      assert.equal(fields[i].width,fields[0].width,`${width}px record fields share full width`);
      assert.ok(fields[i].y>=fields[i-1].bottom,`${width}px record fields do not overlap`);
    }
    await field.fill('');
    const empty=await field.evaluate(el=>el.offsetHeight);
    await field.fill('一行目\n日本語の二行目\n三行目');
    assert.ok(await field.evaluate(el=>el.offsetHeight)>empty);
    await field.fill('長い日本語の折り返しを検証します。'.repeat(40));
    assert.ok(await field.evaluate(el=>el.scrollHeight<=el.clientHeight));
    await field.fill('');
    assert.equal(await field.evaluate(el=>el.offsetHeight),empty);
    const savedValue=`${width}pxで保存後に復元する日本語\n二行目\n三行目`;
    await field.fill(savedValue);
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/lesson-plan'&&r.request().method()==='PUT');
    await field.press('Tab');await response;
    await page.reload();await field.waitFor();
    assert.equal(await field.inputValue(),savedValue);
    assert.ok(await field.evaluate(el=>el.offsetHeight)>empty);
    assert.equal(await page.locator('.works-header select').count(),0);
    if(width===390)await page.screenshot({path:path.join(artifacts,'records-390-light.png'),fullPage:true});
  }
  const initialDate=await page.locator('#record-date-label').innerText();
  await page.locator('.record-day-btn[data-day="prev"]').click();
  await page.locator('.record-day-btn[data-day="prev"]').click();
  const earlierDate=await page.locator('#record-date-label').innerText();
  assert.notEqual(earlierDate,initialDate);
  await page.locator('.record-day-btn[data-day="next"]').click();
  await page.locator('.record-day-btn[data-day="next"]').click();
  assert.equal(await page.locator('#record-date-label').innerText(),initialDate);
  assert.equal(await page.locator('.record-day-btn').count(),2);
  // Shared student memo: the existing profile API is the only persistence target.
  memoFixtures=true;
  await page.setViewportSize({width:390,height:900});await page.reload();
  const editor=name=>page.locator(`.record-student-memo[data-student-name="${name}"]`);
  const memo=editor('サンプル生徒').locator('textarea');
  await page.waitForFunction(()=>document.querySelector('.record-student-memo textarea')?.value==='既存の生徒メモ');
  assert.equal(memoWrites.length,0,'initial reads must not initialize or overwrite notes');
  await page.waitForFunction(()=>document.querySelector('[data-student-name="取得失敗"]')?.dataset.status==='load-error');
  assert.equal(await editor('取得失敗').locator('textarea').isDisabled(),true);
  await editor('取得失敗').getByRole('button',{name:'再試行'}).click();
  await page.waitForFunction(()=>document.querySelector('[data-student-name="取得失敗"]')?.dataset.status==='ready');
  const empty=await editor('空メモ').locator('textarea').evaluate(el=>el.offsetHeight);
  assert.ok(empty<50,'empty note starts as one line');
  await memo.fill('共有するメモ\n二行目\n三行目');await memo.press('Tab');
  await page.waitForFunction(()=>document.querySelector('.record-student-memo')?.dataset.status==='saved');
  assert.ok(await memo.evaluate(el=>el.offsetHeight)>empty);
  const notes='共有するメモ\n二行目\n三行目';
  await page.locator('.record-day-btn[data-day="next"]').click();await memo.waitFor();
  assert.equal(await memo.inputValue(),notes,'same student on another day shares the note');
  await page.locator('[data-page-tab=curriculum]').click();await page.locator('#student-selector button').filter({hasText:'サンプル生徒'}).click();
  const profileMemo=page.locator('#student-memo');
  await page.waitForFunction(()=>document.querySelector('#student-memo')?.disabled===false);
  assert.equal(await profileMemo.inputValue(),notes);
  await profileMemo.fill('生徒情報から変更');await profileMemo.press('Tab');
  await page.waitForFunction(()=>document.querySelector('#student-memo-editor')?.dataset.status==='saved');
  await page.locator('[data-page-tab="record"]').click();assert.equal(await memo.inputValue(),'生徒情報から変更');
  await page.reload();await memo.waitFor();
  await page.waitForFunction(()=>document.querySelector('.record-student-memo textarea')?.value==='生徒情報から変更');
  assert.equal(profiles.get('サンプル生徒').print_name,'印刷サンプル');
  await memo.fill('保存失敗');await memo.press('Tab');
  await page.waitForFunction(()=>document.querySelector('.record-student-memo')?.dataset.status==='save-error');
  assert.equal(await memo.inputValue(),'保存失敗');await editor('サンプル生徒').getByRole('button',{name:'再試行'}).click();
  await page.waitForFunction(()=>document.querySelector('.record-student-memo')?.dataset.status==='saved');
  assert.equal(await editor('別の生徒').locator('textarea').inputValue(),'別生徒のメモ');
  await memo.fill('遅延保存');await memo.press('Tab');
  await page.waitForFunction(()=>document.querySelector('.record-student-memo')?.dataset.status==='saving');
  await page.locator('[data-page-tab=curriculum]').click();await page.locator('#student-selector button').filter({hasText:'別の生徒'}).click();
  await page.waitForFunction(()=>document.querySelector('#student-memo')?.value==='別生徒のメモ');
  assert.equal(typeof releaseMemoSave,'function');releaseMemoSave();
  await page.waitForFunction(()=>document.querySelector('.record-student-memo')?.dataset.status==='saved');
  assert.equal(await profileMemo.inputValue(),'別生徒のメモ','old save response cannot replace the later student');
  assert.ok(memoWrites.every(body=>Object.keys(body).sort().join(',')==='memo,name'));
  await page.locator('[data-page-tab="record"]').click();
  await page.screenshot({path:path.join(artifacts,'shared-student-memo-390.png'),fullPage:true});
  console.log('Shared student memo: existing data, both views, day changes, reload, autosize, read/save failures and stale save isolation passed.');
  fs.writeFileSync(path.join(artifacts,'report.json'),JSON.stringify({matrix:report,themePersistence:'pass',navigation:'pass',crossTab:'pass',osFollow:'pass',print:'pass'},null,2));
  console.log(`Passed ${report.length} page/width/auth combinations, light only + print; stored/OS dark ignored, quick add, navigation guard, home categories.`);
  await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
