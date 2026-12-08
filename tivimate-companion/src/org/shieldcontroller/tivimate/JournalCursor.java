package org.shieldcontroller.tivimate;

import java.io.File;
import java.io.FileInputStream;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/** A bounded-file cursor, not an in-memory copy of viewing history. Caller holds EventStore.LOCK. */
public final class JournalCursor {
  public interface Sequence { long get(String line) throws Exception; }
  public interface Sink { boolean add(String line) throws Exception; }
  private long offset, sequence, first;
  public void reset() { offset=0; sequence=0; first=0; }
  public long first() { return first; }
  public boolean read(File file,long after,Sequence parse,Sink sink) throws Exception {
    if(!file.exists()) { reset(); return true; }
    if(file.length()<offset || after<sequence) reset();
    try(FileInputStream fileInput=new FileInputStream(file)) {
      fileInput.getChannel().position(offset);
      try(BufferedInputStream reader=new BufferedInputStream(fileInput)) {
        long position=offset;int value;
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        while((value=reader.read())!=-1) {
          position++;
          if(value!='\n') { bytes.write(value); continue; }
          String line=new String(bytes.toByteArray(),StandardCharsets.UTF_8);bytes.reset();
          long seq=parse.get(line);
          if(first==0) first=seq;
          if(seq>after && !sink.add(line)) return false;
          sequence=seq;
          offset=position;
        }
        // An incomplete final line is retried on the next export, never acknowledged.
      }
    }
    return true;
  }
}
