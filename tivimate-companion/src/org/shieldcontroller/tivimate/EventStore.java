package org.shieldcontroller.tivimate;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.util.Base64;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;
/** Bounded, read-only export; other Android apps cannot read viewing history. */
public final class EventStore extends ContentProvider {
  static final Object LOCK=new Object();
  @Override public boolean onCreate(){return true;}
  @Override public Bundle call(String method,String arg,Bundle extras){
    if(Binder.getCallingUid()!=2000 && Binder.getCallingUid()!=0) throw new SecurityException("ADB shell only");
    if(!"events".equals(method)) throw new IllegalArgumentException("Unknown method");
    try {
      long after=Long.parseLong(arg==null?"0":arg); if(after<0) throw new IllegalArgumentException();
      JSONArray rows=new JSONArray();long first=0;int bytes=0;
      synchronized(LOCK){
        files: for(String name:new String[]{"events.previous.jsonl","events.jsonl"}){
          File file=new File(getContext().getFilesDir(),name);if(!file.exists())continue;
          try(BufferedReader in=new BufferedReader(new InputStreamReader(new FileInputStream(file),StandardCharsets.UTF_8))){
            String line;while((line=in.readLine())!=null){
              JSONObject row=new JSONObject(line);long seq=row.getLong("seq");if(first==0)first=seq;
              if(seq<=after)continue;
              if(rows.length()>=100 || bytes+line.length()>180000)break files;
              rows.put(row);bytes+=line.length();
            }
          }
        }
      }
      JSONObject result=new JSONObject();result.put("version",1);result.put("last",getContext().getSharedPreferences("sequence",0).getLong("last",0));result.put("first",first);result.put("rows",rows);
      Bundle out=new Bundle();out.putString("payload",Base64.encodeToString(result.toString().getBytes(StandardCharsets.UTF_8),Base64.NO_WRAP));return out;
    }catch(Exception e){throw new IllegalArgumentException("Export unavailable");}
  }
  @Override public Cursor query(Uri u,String[] p,String s,String[] a,String sort){throw new SecurityException();}
  @Override public String getType(Uri u){return null;}
  @Override public Uri insert(Uri u,ContentValues v){throw new SecurityException();}
  @Override public int delete(Uri u,String s,String[] a){throw new SecurityException();}
  @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new SecurityException();}
}
