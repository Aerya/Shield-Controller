import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.List;
import org.shieldcontroller.tivimate.JournalCursor;

public final class JournalCursorTest {
  public static void main(String[] args) throws Exception {
    File file=File.createTempFile("tivimate-journal", ".jsonl");
    try {
      Files.write(file.toPath(),"1:épisode\n2:pause\n3:reprise\n".getBytes(StandardCharsets.UTF_8));
      JournalCursor cursor=new JournalCursor();
      int[] parsed={0};List<String> rows=new ArrayList<>();
      JournalCursor.Sequence sequence=line->{parsed[0]++;return Long.parseLong(line.split(":")[0]);};
      if(cursor.read(file,0,sequence,line->{if(rows.size()==2)return false;rows.add(line);return true;})) throw new AssertionError("batch limit");
      if(rows.size()!=2 || !rows.get(0).equals("1:épisode")) throw new AssertionError("UTF-8 / batch");
      rows.clear();cursor.read(file,2,sequence,line->{rows.add(line);return true;});
      if(!rows.equals(java.util.Arrays.asList("3:reprise"))) throw new AssertionError("resume after batch");
      parsed[0]=0;rows.clear();cursor.read(file,3,sequence,line->{rows.add(line);return true;});
      if(parsed[0]!=0 || !rows.isEmpty() || cursor.first()!=1) throw new AssertionError("unchanged journal must not be reparsed");
      Files.write(file.toPath(),"4:suivant\n".getBytes(StandardCharsets.UTF_8),StandardOpenOption.APPEND);
      cursor.read(file,3,sequence,line->{rows.add(line);return true;});
      if(parsed[0]!=1 || !rows.equals(java.util.Arrays.asList("4:suivant"))) throw new AssertionError("incremental append");
      rows.clear();cursor.read(file,1,sequence,line->{rows.add(line);return true;});
      if(rows.size()!=3 || !rows.get(0).equals("2:pause")) throw new AssertionError("retry / backward cursor");
      Files.write(file.toPath(),"5:rotation\n".getBytes(StandardCharsets.UTF_8));
      rows.clear();cursor.reset();cursor.read(file,4,sequence,line->{rows.add(line);return true;});
      if(cursor.first()!=5 || rows.size()!=1) throw new AssertionError("rotation");
      rows.clear();cursor.reset();
      if(cursor.read(file,4,sequence,line->false)) throw new AssertionError("byte budget rejection");
      cursor.read(file,4,sequence,line->{rows.add(line);return true;});
      if(rows.size()!=1) throw new AssertionError("rejected record must not be skipped");
      Files.write(file.toPath(),"6:part".getBytes(StandardCharsets.UTF_8),StandardOpenOption.APPEND);
      rows.clear();cursor.read(file,5,sequence,line->{rows.add(line);return true;});
      if(!rows.isEmpty()) throw new AssertionError("partial write acknowledged");
      Files.write(file.toPath(),"ial\n".getBytes(StandardCharsets.UTF_8),StandardOpenOption.APPEND);
      cursor.read(file,5,sequence,line->{rows.add(line);return true;});
      if(!rows.equals(java.util.Arrays.asList("6:partial"))) throw new AssertionError("partial write retry");
      System.out.println("JournalCursor: batching, retries, rotation, UTF-8 and incremental reads passed");
    } finally { file.delete(); }
  }
}
