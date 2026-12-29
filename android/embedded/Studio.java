package app.nasven;

import android.app.Activity;
import android.app.AlertDialog;
import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import org.json.JSONObject;

public final class Studio extends Activity {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private LinearLayout panel;
    private TextView status,detail;
    private Button launch,stop;
    private WebView browser;
    private boolean pending;
    private PermissionRequest pendingWebMic;
    private boolean nativeSpeechPending;
    private String speechLanguage="hi-IN";
    private static final int MIC_PERMISSION=71, SPEECH_RESULT=72;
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
        s.setUserAgentString(s.getUserAgentString()+" NasvenAndroid/1");
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        browser.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){
                runOnUiThread(()->{
                    if(!request.getOrigin().toString().equals(base)||
                       !java.util.Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)){
                        request.deny();return;
                    }
                    pendingWebMic=request;
                    requestMicrophone();
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request){
                if(pendingWebMic==request)pendingWebMic=null;
            }
        });
        browser.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                Uri target=request.getUrl();
                if(request.isForMainFrame()&&"nasven-speech".equals(target.getScheme())&&
                   "start".equals(target.getHost())&&view==browser&&!Engine.endpoint.isEmpty()){
                    startNativeSpeech(target.getQueryParameter("lang"));
                    return true;
                }
                String url=target.toString();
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
    private void startNativeSpeech(String language){
        if(browser==null||Engine.endpoint.isEmpty()||nativeSpeechPending)return;
        speechLanguage="en-IN".equals(language)?"en-IN":"hi-IN";
        nativeSpeechPending=true;
        requestMicrophone();
    }
    private void requestMicrophone(){
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED){
            microphoneGranted();return;
        }
        if(shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)){
            new AlertDialog.Builder(this).setTitle("Microphone access")
                .setMessage("Allow microphone access to speak to Nasven Studio.")
                .setPositiveButton("Ask again",(dialog,which)->requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MIC_PERMISSION))
                .setNegativeButton("Cancel",(dialog,which)->microphoneDenied()).show();
        }else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MIC_PERMISSION);
    }
    private void microphoneGranted(){
        if(pendingWebMic!=null){
            pendingWebMic.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            pendingWebMic=null;
        }
        if(nativeSpeechPending)startRecognizer();
    }
    private void microphoneDenied(){
        if(pendingWebMic!=null){pendingWebMic.deny();pendingWebMic=null;}
        if(nativeSpeechPending){nativeSpeechPending=false;sendSpeechResult("","not-allowed");}
    }
    @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] results){
        super.onRequestPermissionsResult(requestCode,permissions,results);
        if(requestCode!=MIC_PERMISSION)return;
        if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED){microphoneGranted();return;}
        microphoneDenied();
        if(!shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)){
            new AlertDialog.Builder(this).setTitle("Microphone permission blocked")
                .setMessage("Android is not showing the permission dialog. Open app settings to allow the microphone.")
                .setPositiveButton("Open settings",(dialog,which)->{
                    Intent i=new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()));
                    startActivity(i);
                }).setNegativeButton("Later",null).show();
        }
    }
    private void startRecognizer(){
        nativeSpeechPending=false;
        try{
            Intent i=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE,speechLanguage);
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1);
            startActivityForResult(i,SPEECH_RESULT);
        }catch(Exception e){sendSpeechResult("","recognizer-unavailable");}
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
        super.onActivityResult(requestCode,resultCode,data);
        if(requestCode!=SPEECH_RESULT)return;
        ArrayList<String> words=data==null?null:data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if(resultCode==RESULT_OK&&words!=null&&!words.isEmpty())sendSpeechResult(words.get(0),"");
        else sendSpeechResult("","cancelled");
    }
    private void sendSpeechResult(String text,String error){
        if(browser==null||Engine.endpoint.isEmpty())return;
        JSONObject message=new JSONObject();
        try{
            message.put("type","nasven:native-speech");
            message.put("text",text);
            message.put("error",error);
            browser.postWebMessage(new WebMessage(message.toString()),Uri.parse(Engine.endpoint));
        }catch(org.json.JSONException ignored){}
    }
    private void closeBrowser(){
        if(pendingWebMic!=null){pendingWebMic.deny();pendingWebMic=null;}
        nativeSpeechPending=false;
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
