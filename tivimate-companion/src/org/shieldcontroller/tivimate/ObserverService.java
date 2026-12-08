package org.shieldcontroller.tivimate;

import android.accessibilityservice.AccessibilityService;
import android.media.AudioManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;

public final class ObserverService extends AccessibilityService {
  private static final String TARGET="ar.tvplayer.tv";
  private final Handler main=new Handler(Looper.getMainLooper());
  private HandlerThread writerThread;
  private Handler writer;
  private long lastContent=-10000, lastRecorded=-30000;
  private boolean foreground=false;
  private final Runnable contentCapture=()->{lastContent=SystemClock.elapsedRealtime();capture("TYPE_WINDOW_CONTENT_CHANGED",null);};
  private String lastSnapshot="";
  private int pendingWrites=0;

  private final Runnable pulse=new Runnable() { public void run() {
    capture("sample",null);
    main.postDelayed(this,foreground?1000:5000);
  }};
  @Override protected void onServiceConnected() {
    writerThread=new HandlerThread("TiviMateObserverWriter"); writerThread.start(); writer=new Handler(writerThread.getLooper());
    capture("connected",null);
    main.postDelayed(pulse,1000);
  }
  @Override public void onAccessibilityEvent(AccessibilityEvent event) {
    if (event==null || !TARGET.contentEquals(event.getPackageName()==null?"":event.getPackageName())) return;
    if (String.valueOf(event.getClassName()).contains("Subtitle")) return;
    if (event.getEventType()==AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
      long now=SystemClock.elapsedRealtime();
      main.removeCallbacks(contentCapture);
      if(now-lastContent<500) { main.postDelayed(contentCapture,500-(now-lastContent)); return; }
      lastContent=now;
    }
    capture(AccessibilityEvent.eventTypeToString(event.getEventType()),event);
  }
  private void capture(String kind,AccessibilityEvent event) {
    if (writer==null) return;
    AccessibilityNodeInfo root=null;
    try {
      JSONObject row=new JSONObject(); row.put("kind",kind);row.put("time_ms",System.currentTimeMillis());row.put("elapsed_ms",SystemClock.elapsedRealtime());
      AudioManager audio=(AudioManager)getSystemService(AUDIO_SERVICE);
      row.put("music_active_global",audio!=null && audio.isMusicActive());
      root=getRootInActiveWindow();
      boolean target=root!=null && TARGET.contentEquals(root.getPackageName()==null?"":root.getPackageName());
      row.put("tivimate_foreground",target);
      foreground=target;
      JSONArray nodes=new JSONArray(); boolean sensitive=false;
      if(target) {
        ArrayDeque<AccessibilityNodeInfo> q=new ArrayDeque<>();q.add(AccessibilityNodeInfo.obtain(root));int visited=0;
        try {
          while(!q.isEmpty() && visited++<160 && nodes.length()<60) {
            AccessibilityNodeInfo n=q.removeFirst();
            try {
              String cls=String.valueOf(n.getClassName());
              if(n.isPassword() || n.isEditable() || cls.contains("EditText")) {sensitive=true;continue;}
              if(cls.contains("Subtitle")) continue;
              if(n.isVisibleToUser()) {
                String raw=n.getText()==null?"":n.getText().toString();
                String desc=n.getContentDescription()==null?"":n.getContentDescription().toString();
                if(TextFilter.sensitiveLabel(raw) || TextFilter.sensitiveLabel(desc)) sensitive=true;
                String text=TextFilter.safe(raw),description=TextFilter.safe(desc);
                if(!text.isEmpty() || !description.isEmpty()) {
                  JSONObject node=new JSONObject();node.put("text",text);node.put("description",description);
                  node.put("view_id",TextFilter.safe(n.getViewIdResourceName()));node.put("class",cls);
                  node.put("focused",n.isFocused());node.put("selected",n.isSelected());node.put("clickable",n.isClickable());nodes.put(node);
                }
              }
              for(int i=0;i<n.getChildCount() && q.size()<160;i++){AccessibilityNodeInfo c=n.getChild(i);if(c!=null)q.add(c);}
            } finally {n.recycle();}
          }
        } finally {while(!q.isEmpty())q.removeFirst().recycle();}
      }
      if(sensitive) {nodes=new JSONArray(); row.put("sensitive_screen_omitted",true);}
      if(event!=null && !sensitive && target) {
        JSONArray labels=new JSONArray();for(CharSequence t:event.getText()){String v=TextFilter.safe(t);if(!v.isEmpty() && !TextFilter.sensitiveLabel(v)) labels.put(v);if(labels.length()>=6)break;}
        row.put("event_text",labels);row.put("event_class",String.valueOf(event.getClassName()));
      }
      String snapshot=nodes.toString();boolean same=(snapshot+":"+target+":"+row.optBoolean("music_active_global")).equals(lastSnapshot);row.put("same_snapshot",same);
      long now=SystemClock.elapsedRealtime();
      boolean periodic=kind.equals("sample");
      // Record changes (including pause/resume) immediately; unchanged samples only keep a heartbeat.
      String identity=snapshot+":"+target+":"+row.optBoolean("music_active_global");
      boolean changed=!identity.equals(lastSnapshot);
      if(periodic && !changed && now-lastRecorded<30000) return;
      if(periodic && !changed) row.put("kind","heartbeat");
      row.put("nodes",nodes);lastSnapshot=identity;lastRecorded=now;
      append(row);
    } catch(Exception ignored) {
      try{JSONObject error=new JSONObject();error.put("kind","read_error");error.put("time_ms",System.currentTimeMillis());append(error);}catch(Exception unused){}
    } finally {if(root!=null)root.recycle();}
  }
  private void append(JSONObject row) {
    if(writer==null || pendingWrites>=32) return;
    final byte[] data=(row.toString()+"\n").getBytes(StandardCharsets.UTF_8);pendingWrites++;
    writer.post(new Runnable() { public void run() {try {
      synchronized (EventStore.LOCK) {
        org.json.JSONObject entry=new org.json.JSONObject(new String(data,StandardCharsets.UTF_8));
        android.content.SharedPreferences prefs=getSharedPreferences("sequence",MODE_PRIVATE);
        long seq=prefs.getLong("last",0)+1;
        if(!prefs.edit().putLong("last",seq).commit()) return;
        entry.put("seq",seq);
        File current=new File(getFilesDir(),"events.jsonl");
        if(current.length()>4*1024*1024){File old=new File(getFilesDir(),"events.previous.jsonl");if(old.exists())old.delete();current.renameTo(old);EventStore.rotated();}
        try(FileOutputStream out=new FileOutputStream(current,true)){out.write((entry.toString()+"\n").getBytes(StandardCharsets.UTF_8));}
      }
    } catch(Exception ignored) {} finally {main.post(new Runnable() { public void run() {pendingWrites--;} });} } });
  }
  @Override public void onInterrupt() {}
  @Override public void onDestroy() {main.removeCallbacksAndMessages(null);if(writerThread!=null)writerThread.quitSafely();super.onDestroy();}
}
