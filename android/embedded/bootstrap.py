"""Prepare the official Android 7+ ARM64 Termux bootstrap for Nasven."""
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib,sys
from pathlib import PurePosixPath
source,dest=sys.argv[1:]
expected='92cdf1e22687cf116b5d8faac6748c47afc3ebd29ec3d7e8c7502a107aa46554'
with open(source,'rb') as f:
    if hashlib.file_digest(f,'sha256').hexdigest()!=expected:
        raise SystemExit('Unexpected Termux archive checksum')
old=b'/data/data/com.termux'
new=b'/data/data/app.nasven'
assert len(old)==len(new)
with ZipFile(source) as src, ZipFile(dest,'w',ZIP_DEFLATED) as out:
    for file in src.infolist():
        path=PurePosixPath(file.filename)
        if path.is_absolute() or '..' in path.parts: raise ValueError(path)
        data=src.read(file)
        if path.suffix not in ('.zip','.apk','.jar','.dex','.gpg','.whl'):
            data=data.replace(old,new)
        out.writestr(file.filename,data)
    out.writestr('etc/apt/apt.conf.d/99nasven',
        b'Dir::Bin::dpkg "' +new+b'/files/usr/bin/nasven-dpkg";\n'
        b'DPkg::Pre-Install-Pkgs { "' +new+b'/files/usr/bin/nasven-prepare-debs"; };\n')
    out.writestr('bin/nasven-dpkg',open('embedded/dpkg.sh','rb').read())
    out.writestr('bin/nasven-prepare-debs',open('embedded/prepare-debs.sh','rb').read())
with ZipFile(dest) as z:
    assert z.testzip() is None
    for name in ['bin/apt-get','bin/dpkg','bin/bash','bin/pkg']:
        assert new in z.read(name) and old not in z.read(name)
    assert b'DPkg::Pre-Install-Pkgs' in z.read('etc/apt/apt.conf.d/99nasven')
    assert z.read('bin/nasven-prepare-debs').startswith(b'#!/data/data/app.nasven/')
    print('Verified',len(z.namelist()),'entries')
