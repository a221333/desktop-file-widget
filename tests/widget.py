"""Run from the repository root with Playwright and Chromium. IPC is simulated."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory='src'))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM', '/usr/bin/chromium'))
    p = browser.new_page(viewport={'width': 470, 'height': 660})
    p.set_default_timeout(3000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.route('https://api.github.com/**', lambda r: r.abort())
    mock = """window.calls=[];window.events={};
    const data=Array.from({length:500},(_,i)=>({path:'C:/'+i+'.txt',name:'合同台账'+(2600+i)+'.txt',time:Date.now(),ext:'txt',app:'文本',pinned:i===0}));
    let bag=[],cfg={opacity:'high',hotkey:'Alt+Q',registered:true,tips:true,roots:[]};
    window.__TAURI__={core:{invoke:async(c,a={})=>{
      calls.push([c,a]);
      if(c==='basket'){
        if(a.action==='add') bag=data.filter(i=>a.paths.includes(i.path));
        if(a.action==='clear')bag=[];
        return bag;
      }
      if(c==='set_setting'){cfg[a.key]=a.value;events['settings-changed']();}
      if(c==='copy_to_folder')return {done:a.paths.length,skipped:0,failed:[],conflicts:[]};
      if(c==='plugin:dialog|save')return 'C:/out.zip';
      if(c==='create_zip')return {done:a.paths.length,skipped:0,failed:[],conflicts:[]};
      if(c==='recycle_files')return a.paths.slice(0,1);
      if(c==='get_recent')return data.slice(0,40);
      if(c==='catalog')return {downloads:data,modified:data.slice(1),errors:[]};
      if(c==='details'&&a.path.endsWith('.xlsx')){
        if(a.path==='bad.xlsx')throw Error('无法读取工作簿');
        return {table:window.sheetPages[a.sheet===0?a.page:a.sheet+1]};
      }
      if(c==='details')return {text:'内容 '+a.path,size:1024,modified:Date.now()};
      if(c==='get_settings')return {...cfg};
      if(c==='search_files')return a.query==='ht'?[0]:[];
      if(c==='get_favorites')return [{name:'归档',path:'D:/归档',isDir:true},data[5]];
      if(c==='clipboard_files')return [data[2].path];
    }},event:{listen:(key,cb)=>events[key]=cb},webviewWindow:{getCurrentWebviewWindow:()=>({onDragDropEvent:cb=>window.drop=cb})}};"""
    p.add_init_script(mock)
    if os.environ.get("WIDGET_BASELINE"):
        import subprocess
        import statistics
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as folder:
            for name in ("app.js", "index.html", "style.css"):
                old = subprocess.check_output(["git", "show", os.environ["WIDGET_BASELINE"]+":src/"+name])
                Path(folder, name).write_bytes(old)
            previous = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=folder))
            Thread(target=previous.serve_forever, daemon=True).start()
            for version, site in [('baseline',previous), ('current',server)]:
                samples=[]
                for _ in range(3):
                    probe=browser.new_page(viewport={'width':470,'height':660})
                    probe.add_init_script(mock)
                    probe.goto(f'http://127.0.0.1:{site.server_port}/')
                    probe.wait_for_selector('#recent-list .tile')
                    probe.wait_for_timeout(400)
                    probe.evaluate('calls.length=0')
                    cdp=probe.context.new_cdp_session(probe)
                    cdp.send('HeapProfiler.collectGarbage')
                    samples.append(cdp.send('Runtime.getHeapUsage')['usedSize'])
                    probe.close()
                print(version,'idle Chromium JS bytes',samples,'median',statistics.median(samples))
            previous.shutdown()
    p.goto(f'http://127.0.0.1:{server.server_port}/')
    import json
    fixture = os.getenv("WIDGET_SHEET_PAGES")
    sheets = ['合同台账','汇总','空表']
    pages = json.loads(open(fixture,encoding='utf-8').read()) if fixture else [
        dict(sheets=sheets,rows=[[0,[[0,'编号'],[26,'2040']]]],more=True),
        dict(sheets=sheets,rows=[[40,[[0,'40']]]]),
        dict(sheets=sheets,rows=[[3,[[3,'<b>中文</b>']]]]),
        dict(sheets=sheets,rows=[]),
    ]
    p.evaluate('pages=>window.sheetPages=pages',pages)
    p.wait_for_selector('#recent-list .tile')
    p.evaluate("preview({name:'台账.xlsx',path:'台账.xlsx',ext:'xlsx'})")
    assert '编号' in p.inner_text('#content') and '2040' in p.inner_text('#content')
    assert p.inner_text('#content thead td:last-child')=='AA'
    assert not p.evaluate("calls.some(([c,a])=>c==='office_preview'&&a.path)")
    p.click('#forward')
    assert p.inner_text('#content tbody td:first-child')=='41'
    p.select_option('#sheet',label='汇总')
    assert '<b>中文</b>' in p.inner_text('#content') and not p.locator('#content b').count()
    p.select_option('#sheet',label='空表')
    assert '没有可显示' in p.inner_text('#content')
    p.evaluate("preview({name:'bad.xlsx',path:'bad.xlsx',ext:'xlsx'})")
    assert '无法读取' in p.inner_text('#content')
    p.click('#close')
    recent = p.locator('#recent-list .tile')
    folder = p.locator('#fav-list .tile').first
    assert recent.first.locator('mark').inner_text() == '2600'
    folder.click()
    p.keyboard.press('Delete')
    assert not p.is_visible('#recycle')
    recent.first.click(button='right')
    p.get_by_text('删除文件到回收站…').click()
    assert p.inner_text('#recycle li')=='C:/0.txt'
    p.keyboard.press('Escape')
    assert not p.is_visible('#recycle')
    assert not p.evaluate("calls.some(([c])=>c==='recycle_files')")
    recent.first.click()
    recent.nth(1).click(modifiers=['Control'])
    p.keyboard.press('Shift+Delete')
    assert not p.is_visible('#recycle')
    p.keyboard.press('Delete')
    assert p.locator('#recycle li').all_text_contents()==['C:/0.txt','C:/1.txt']
    assert not p.evaluate("calls.some(([c])=>c==='recycle_files')")
    p.click('#recycle-confirm')
    assert p.evaluate("calls.filter(([c])=>c==='recycle_files').length===1")
    assert '未回收 1 项' in p.inner_text('#toast')
    recent.first.click()
    recent.nth(1).click(modifiers=['Control'])
    p.keyboard.press('Control+c')
    assert p.evaluate("calls.some(([c,a])=>c==='transfer'&&!a.drag&&a.paths.length===2)")
    p.click('#put')
    assert '2 项' in p.inner_text('#total')
    p.click('#cancel')
    recent.first.drag_to(folder)
    assert p.evaluate("calls.some(([c,a])=>c==='copy_to_folder'&&a.dir==='D:/归档'&&a.paths[0]==='C:/0.txt')")
    folder.click()
    p.keyboard.press('Control+v')
    assert p.evaluate("calls.some(([c,a])=>c==='copy_to_folder'&&a.paths[0]==='C:/2.txt')")
    recent.first.click()
    p.keyboard.press('Space')
    assert p.inner_text('#content') == '内容 C:/0.txt'
    p.keyboard.press('ArrowRight')
    assert p.inner_text('#content') == '内容 C:/1.txt'
    p.keyboard.press('Escape')
    p.keyboard.press('Control+f')
    p.fill('#query','ht')
    p.wait_for_function("document.querySelectorAll('#recent-list .tile').length===1")
    p.keyboard.press('Escape')
    p.click('[data-feed=downloads]')
    assert p.evaluate('rows.get(recentList).length') == 500
    assert recent.count() < 30
    p.evaluate('recentList.parentElement.scrollTop=99999')
    p.wait_for_function("recentList.innerText.includes('3099')")
    p.click('[data-feed=pinned]')
    assert recent.count() == 1
    p.click('#basket-toggle')
    assert p.locator('#basket-list .tile').count() == 2
    p.click('#zip')
    assert p.evaluate("calls.some(([c,a])=>c==='create_zip'&&a.paths.length===2&&a.dest==='C:/out.zip')")
    p.click('#clear')
    assert '0 项' in p.inner_text('#total')
    p.click('#btn-privacy')
    assert p.locator('body.privacy-mode').count() == 1
    assert not p.is_visible('#basket')
    p.click('#btn-privacy')
    p.click('[data-feed=recent]')
    p.click('#btn-menu')
    p.get_by_text('快捷键、预览与监控目录…').click()
    assert p.input_value('#key') == 'Alt+Q'
    p.fill('#key','Ctrl+Alt+J')
    p.click('#bind')
    assert p.evaluate("calls.some(([c,a])=>c==='shortcut'&&a.key==='Ctrl+Alt+J')")
    p.click('#done')
    recent.first.hover()
    p.wait_for_selector('#tip:not(.hidden)')
    assert 'C:/0.txt' in p.inner_text('#tip')
    p.mouse.move(0,0)
    p.keyboard.press('Control+f')
    p.select_option('#type',label='PDF')
    assert recent.count()==0
    p.select_option('#type',value='')
    p.select_option('#days',value='1')
    assert recent.count()>0
    p.keyboard.press('Escape')
    p.click('[data-feed=modified]')
    assert recent.first.locator('mark').inner_text()=='2601'
    p.click('[data-feed=recent]')
    assert p.evaluate('''compareNames([{name:"同名合同.pdf",path:"C:/A/同名合同.pdf"},
      {name:"同名合同.pdf",path:"C:/B/同名合同.pdf"}]).size''')==2
    # Marquee begins in the gap between the two columns.
    left=recent.first.bounding_box()
    right=recent.nth(1).bounding_box()
    p.mouse.move(right['x']-4,left['y']+10)
    p.mouse.down()
    p.mouse.move(left['x']+10,left['y']+108,steps=5)
    p.mouse.up()
    assert p.evaluate('selected.size')==2
    p.keyboard.press('Escape')
    # Cross-window copy handoff, no handoff for folders, and Escape cancellation.
    def drag_out(locator, cancel=False):
        box = locator.bounding_box()
        p.mouse.move(box['x']+20, box['y']+30)
        p.mouse.down()
        p.mouse.move(12, 120, steps=4)
        if cancel:
            p.keyboard.press('Escape')
        p.mouse.move(-5, 120)
        p.mouse.up()
    recent.first.click()
    recent.nth(2).click(modifiers=['Shift'])
    drag_out(recent.first)
    assert p.evaluate("calls.some(([c,a])=>c==='transfer'&&a.drag&&a.paths.length===3)")
    drag_out(folder)
    drag_out(recent.first, True)
    assert p.evaluate("calls.filter(([c,a])=>c==='transfer'&&a.drag).length") == 1
    assert p.locator('.ghost').count() == 0
    p.click('[data-feed=downloads]')
    recent.first.click()
    p.keyboard.press('Control+a')
    p.click('#put')
    assert '500 项' in p.inner_text('#total')
    p.click('#cancel')
    assert p.locator('#basket-list .tile').count() < 30
    p.evaluate("events['widget-hidden']()")
    assert p.locator('.tile').count() == 0
    p.evaluate("events['widget-shown']()")
    recent.first.wait_for()
    p.evaluate("clearSelection();calls.length=0")
    client=p.context.new_cdp_session(p)
    def heap():
        client.send('HeapProfiler.collectGarbage')
        return client.send('Runtime.getHeapUsage')['usedSize']
    before=heap()
    p.evaluate("""async()=>{
      const query=document.querySelector('#query');
      for(let i=0;i<500;i++){query.value=String(2600+i%40);await filter();}
      query.value='';await filter();
    }""")
    p.evaluate("""async()=>{
        for(let i=0;i<100;i++){
          preview(recent[i%recent.length]);
          await new Promise(resolve=>setTimeout(resolve,0));
          if(!content.textContent.startsWith('内容')) throw Error('preview did not finish');
          closePreview();
        }
        calls.length=0;
    }""")
    p.wait_for_timeout(500)
    after=heap()
    print(f'Chromium JS heap after GC, bytes before={before} after={after} delta={after-before}')
    assert p.locator('#content > *').count()==0
    assert 0 < recent.count() < 30
    assert not errors, errors
    print('Widget UI checks passed')
    browser.close()
server.shutdown()
