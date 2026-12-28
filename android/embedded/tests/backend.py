import sys, tempfile, os, subprocess, json, http.client
from pathlib import Path
assets=Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory() as home:
    for cycle in range(2):
        p=subprocess.Popen(['bash',str(assets/'setup.sh')],env={**os.environ,'HOME':home,'NASVEN_ASSETS':str(assets)},stdout=subprocess.PIPE,text=True)
        try:
            for line in p.stdout:
                if line.startswith('NASVEN_READY '):
                    _,port,key=line.split()
                    break
            else: raise Exception('No server')
            c=http.client.HTTPConnection('127.0.0.1',int(port),timeout=8)
            headers={'Cookie':'nasven_session='+key,'Content-Type':'application/json'}
            c.request('GET','/api/health',headers=headers)
            assert json.loads(c.getresponse().read())['ok']
            c.request('GET','/',headers=headers)
            assert b'id="root"' in c.getresponse().read()
            c.request('GET','/api/customizations',headers=headers)
            assert any(b['name']=='coding-workbench' for b in json.loads(c.getresponse().read())['plugins'])
            c.request('POST','/api/conversations','{}',headers)
            conv=json.loads(c.getresponse().read())
            c.request('POST','/api/conversations/'+conv['id']+'/chat',json.dumps({'message':'Use plugin_project_map'}),headers)
            result=c.getresponse().read()
            assert b'fileCount' in result and b'event: done' in result
            print('Server, UI, tools and demo turn passed on cycle',cycle+1)
        finally:
            p.terminate();p.wait(timeout=10)
