package app.nasven;
import java.io.*;
import java.nio.file.*;

class Check {
 public static void main(String[] args)throws Exception{
    File base=Files.createTempDirectory(Paths.get(args[0]),"test-").toFile();
    for(int n=0;n<2;n++){
        try(InputStream in=new FileInputStream(args[1])){Bootstrap.unpack(in,base);}
    }
    Path usr=base.toPath().resolve("usr");
    for(String name:new String[]{"sh","bash","apt-get","nasven-dpkg","realpath","tar","dpkg-deb","sed","env","gpgv"}){
        if(!Files.isExecutable(usr.resolve("bin/"+name)))throw new IOException(name);
    }
    long links=Files.walk(usr).filter(p->Files.isSymbolicLink(p)).count();
    if(links<1000)throw new IOException("missing links");
    System.out.println("Bootstrap extraction and reuse passed, "+links+" links");
 }
}
