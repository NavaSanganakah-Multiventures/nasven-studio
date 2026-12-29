package app.nasven;

import android.app.Activity;
import android.content.Intent;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.ByteArrayInputStream;

public final class Studio extends Activity {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private LinearLayout panel;
    private TextView status,detail;
    private Button launch,stop;
    private WebView browser;
    private boolean pending;
    private int px(int dp){return Math.round(dp*getResources().getDisplayMetrics().density);}
    private TextView text(String title,int size,int color){
        TextView v=new TextView(this);v.setText(title);v.setTextSize(size);v.setTextColor(color);
        v.setPadding(0,px(9),0,px(9));panel.addView(v,-1,-2);return v;
    }
    private Button action(String title,int bg,int fg){
        Button b=new Button(this);b.setText(title);b.setAllCaps(false);b.setTextColor(fg);
        android.graphics.drawable.GradientDrawable d=new android.graphics.drawable.GradientDrawable();
        d.setColor(bg);d.setCornerRadius(px(12));b.setBackground(d);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,px(52));
        p.topMargin=px(12);panel.addView(b,p);return b;
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().setStatusBarColor(0xff101727);getWindow().setNavigationBarColor(0xff101727);
        screen();
        if(Engine.working)pending=true;
        else if(new java.io.File(getFilesDir(),"home/.studio-v3/ready").isFile()) launch.performClick();
    }
    private void screen(){
        ScrollView scroll=new ScrollView(this);scroll.setBackgroundColor(0xff101727);
        panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(px(24),px(36),px(24),px(26));scroll.addView(panel);setContentView(scroll);
        ImageView icon=new ImageView(this);icon.setImageDrawable(getApplicationInfo().loadIcon(getPackageManager()));
        panel.addView(icon,px(66),px(66));
        text("NASVEN   /   MOBILE",13,0xff69e7c4);
        text("Coding studio",32,Color.WHITE).setTypeface(Typeface.DEFAULT_BOLD);
        text("Termux inside  ·  ARM64",16,0xff85c4ff);
        text("Set up your private workspace on this phone. First launch downloads Node.js, Git and dependencies using the Termux package manager. No separate Termux app is needed.",16,0xffc0cadf);
        launch=action("Set up & open Studio",0xff69e7c4,0xff101727);
        launch.setOnClickListener(v->{
            if(!Engine.endpoint.isEmpty()){open();return;}
            pending=true;launch.setEnabled(false);
            try{startForegroundService(new Intent(this,Engine.class));}
            catch(Exception e){pending=false;Engine.output=e.getMessage();launch.setEnabled(true);}
        });
        stop=action("Stop runtime",0xff253049,Color.WHITE);
        stop.setOnClickListener(v->{pending=false;stopService(new Intent(this,Engine.class));});
        Button copyLog=action("Copy setup log",0xff253049,Color.WHITE);
        copyLog.setOnClickListener(v->{
            String report=Engine.output;
            try{
                java.io.File file=new java.io.File(getFilesDir(),"setup.log");
                if(file.isFile())report=new String(java.nio.file.Files.readAllBytes(file.toPath()),java.nio.charset.StandardCharsets.UTF_8);
            }catch(Exception e){report=report+"\nCould not read full log: "+e.getMessage();}
            android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Nasven setup log",report));
            Toast.makeText(this,"Setup log copied",Toast.LENGTH_SHORT).show();
        });
        status=text("",16,0xff69e7c4);
        detail=text("",12,0xffc0cadf);detail.setTypeface(Typeface.MONOSPACE);
        text("This build stores files privately. Back up projects before uninstalling.",13,0xff9eabc4);
    }
    private final Runnable tick=new Runnable(){
        @Override public void run(){
            if(browser==null){
                boolean online=!Engine.endpoint.isEmpty();
                if(pending&&online)open();
                else{
                    status.setText(online?"Running locally":Engine.working?"Starting workspace…":"Runtime offline");
                    launch.setText(online?"Open Studio":Engine.working?"Setting up…":"Set up & open Studio");
                    launch.setEnabled(!Engine.working||online);
                    stop.setVisibility(online||Engine.working?View.VISIBLE:View.GONE);
                    detail.setText(Engine.output);
                }
            }else if(Engine.endpoint.isEmpty())closeBrowser();
            ui.postDelayed(this,600);
        }
    };
    @Override public void onResume(){super.onResume();ui.post(tick);}
    @Override public void onPause(){ui.removeCallbacks(tick);super.onPause();}
    private void open(){
        final String base=Engine.endpoint;
        if(base.isEmpty())return;
        pending=false;
        browser=new WebView(this);
        WebSettings s=browser.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        browser.setWebChromeClient(new WebChromeClient());
        browser.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                String url=request.getUrl().toString();
                if(url.startsWith(base+"/"))return false;
                if(request.isForMainFrame()&&request.hasGesture()&&url.startsWith("https://")){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}catch(Exception ignored){}
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
                if(req.getUrl().toString().startsWith(base+"/"))return null;
                return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
            }
        });
        setContentView(browser);
        CookieManager.getInstance().setCookie(base+"/","nasven_session="+Engine.cookie+"; HttpOnly; SameSite=Strict; Path=/",ok->{
            if(browser!=null&&ok)browser.loadUrl(base+"/");
            else if(browser!=null){closeBrowser();Engine.output="Could not open private session.";}
        });
    }
    private void closeBrowser(){
        WebView old=browser;browser=null;screen();if(old!=null)old.destroy();
    }
    @Override public void onBackPressed(){
        if(browser==null){super.onBackPressed();return;}
        WebBackForwardList history=browser.copyBackForwardList();
        int previous=history.getCurrentIndex()-1;
        WebHistoryItem item=previous>=0?history.getItemAtIndex(previous):null;
        if(item!=null&&!Engine.endpoint.isEmpty()&&item.getUrl().startsWith(Engine.endpoint+"/"))browser.goBack();
        else closeBrowser();
    }
}
