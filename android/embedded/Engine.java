package app.nasven;

import android.app.*;
import android.content.Intent;
import android.os.*;
import java.io.*;
import java.util.*;

public final class Engine extends Service {
    static volatile boolean working;
    static volatile String endpoint="", cookie="", output="Ready for first setup";
    private volatile java.lang.Process process;
    private volatile boolean stopping;
    private static final String FILES="/data/data/app.nasven/files";
    private static final String USR=FILES+"/usr";
    private void log(String s){
        output=output+"\n"+s;
        if(output.length()>12000)output=output.substring(output.length()-12000);
    }
    @Override public IBinder onBind(Intent i){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int id){
        if(working)return START_NOT_STICKY;
        working=true;output="Preparing Termux…";
        NotificationManager nm=getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("runtime","Studio runtime",NotificationManager.IMPORTANCE_LOW));
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,Studio.class),PendingIntent.FLAG_IMMUTABLE);
        startForeground(42,new Notification.Builder(this,"runtime").setContentTitle("Nasven Studio")
            .setContentText("Local coding environment active").setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentIntent(open).setOngoing(true).build());
        new Thread(this::launch).start();
        return START_NOT_STICKY;
    }
    private void launch(){
        try{
            if(!Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a"))throw new IOException("This preview requires 64-bit ARM Android.");
            if(!java.nio.file.Files.isSameFile(getFilesDir().toPath(),new File(FILES).toPath()))
                throw new IOException("Install in the primary phone profile.");
            File home=new File(FILES,"home");home.mkdirs();
            try(InputStream in=getAssets().open("termux.zip");
                BufferedReader id=new BufferedReader(new InputStreamReader(getAssets().open("bootstrap.id")))){
                Bootstrap.unpack(in,new File(FILES),id.readLine());
            }
            File assets=getCacheDir();
            for(String name:new String[]{"setup.sh","studio.tar.gz","main.mjs"}){
                try(InputStream in=getAssets().open(name)){Bootstrap.copy(in,new File(assets,name));}
            }
            new File(USR+"/tmp").mkdirs();
            new File(assets,"apt/archives/partial").mkdirs();
            log("Termux installed · starting Bash");
            ProcessBuilder pb=new ProcessBuilder(USR+"/bin/bash",new File(assets,"setup.sh").getPath());
            pb.directory(home).redirectErrorStream(true);
            Map<String,String> env=pb.environment();
            env.put("HOME",home.getPath());env.put("PREFIX",USR);env.put("SHELL",USR+"/bin/bash");
            env.put("PATH",USR+"/bin:/system/bin");env.put("TMPDIR",USR+"/tmp");
            env.put("ANDROID__BUILD_VERSION_SDK",Integer.toString(Build.VERSION.SDK_INT));
            env.put("TERMUX_APP_PACKAGE_MANAGER","apt");
            env.put("TERMUX_MAIN_PACKAGE_FORMAT","debian");env.put("TERMUX_APP__PACKAGE_NAME","app.nasven");
            env.put("LANG","en_US.UTF-8");env.put("TERM","xterm-256color");
            env.put("NASVEN_ASSETS",assets.getPath());env.put("LD_LIBRARY_PATH",USR+"/lib");
            env.put("LD_PRELOAD",USR+"/lib/libtermux-exec-ld-preload.so");
            if(stopping)return;
            process=pb.start();
            if(stopping)process.destroy();
            File logFile=new File(FILES,"setup.log");
            try(BufferedReader r=new BufferedReader(new InputStreamReader(process.getInputStream()));
                PrintWriter fullLog=new PrintWriter(new BufferedWriter(new FileWriter(logFile,false)),true)){
                String line;
                while((line=r.readLine())!=null){
                    if(line.matches("NASVEN_READY [0-9]+ [0-9a-f]{64}")){
                        String[] parts=line.split(" ");
                        cookie=parts[2];endpoint="http://127.0.0.1:"+parts[1];
                        log("Studio is online.");
                    }else if(endpoint.isEmpty()){
                        fullLog.println(line);
                        log(line);
                    }
                }
            }
            int code=process.waitFor();
            if(!stopping)log("Stopped with status "+code+". Copy setup log to identify the cause.");
        }catch(Exception e){log("Could not start: "+e.getMessage());}
        finally{
            if(process!=null&&process.isAlive())process.destroy();
            endpoint="";cookie="";working=false;stopSelf();
        }
    }
    @Override public void onDestroy(){
        stopping=true;
        if(process!=null)process.destroy();
        stopForeground(true);
        super.onDestroy();
    }
}
