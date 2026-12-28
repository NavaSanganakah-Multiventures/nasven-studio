package app.nasven;

import java.io.*;
import java.nio.file.*;
import java.util.zip.*;

final class Bootstrap {
    static void copy(InputStream in, File file)throws IOException {
        try(OutputStream out=new BufferedOutputStream(new FileOutputStream(file))){
            byte[] buf=new byte[65536];
            int n;
            while((n=in.read(buf))!=-1)out.write(buf,0,n);
        }
    }
    static void unpack(InputStream asset,File files)throws IOException{
        File prefix=new File(files,"usr");
        if(new File(prefix,".nasven-installed").isFile())return;
        Path stage=Files.createTempDirectory(files.toPath(),"bootstrap-");
        try(ZipInputStream input=new ZipInputStream(new BufferedInputStream(asset))){
            ZipEntry entry;
            while((entry=input.getNextEntry())!=null){
                String name=entry.getName();
                Path path=stage.resolve(name).normalize();
                if(!path.startsWith(stage))throw new IOException("Invalid bootstrap path");
                if(entry.isDirectory()){Files.createDirectories(path);continue;}
                Files.createDirectories(path.getParent());
                copy(input,path.toFile());
                if(!path.toFile().setExecutable(true,true))throw new IOException("Cannot set permissions: "+name);
            }
        }
        try(BufferedReader reader=Files.newBufferedReader(stage.resolve("SYMLINKS.txt"))){
            String line;
            while((line=reader.readLine())!=null){
                if(line.isEmpty())continue;
                String[] pair=line.split("←",2);
                Path path=stage.resolve(pair[1]).normalize();
                if(!path.startsWith(stage))throw new IOException("Invalid link location");
                Files.createDirectories(path.getParent());
                Files.createSymbolicLink(path,Paths.get(pair[0]));
            }
        }
        for(String bin:new String[]{"bash","apt-get","dpkg","nasven-dpkg","sh"})
            if(!Files.isExecutable(stage.resolve("bin/"+bin)))throw new IOException("Missing "+bin);
        Files.createFile(stage.resolve(".nasven-installed"));
        Files.move(stage,prefix.toPath(),StandardCopyOption.ATOMIC_MOVE);
    }
}
