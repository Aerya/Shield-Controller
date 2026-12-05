import org.shieldcontroller.tivimate.TextFilter;
public class TextFilterTest {
 public static void main(String[] args) {
  String[] rejected={"http://private.example/movie/user/pass/123.mkv","https://server.example","192.0.2.1","abc@example.org","username=secret","token=secret","www.example.net"};
  for(String value:rejected)if(!TextFilter.safe(value).isEmpty())throw new AssertionError("private value leaked");
  String[] accepted={"Dune : Deuxième partie", "Saison 2", "Épisode 03", "01:42:18", "Lire", "2024"};
  for(String value:accepted)if(!TextFilter.safe(value).equals(value))throw new AssertionError("useful label lost");
  if(!TextFilter.sensitiveLabel("Mot de passe") || !TextFilter.sensitiveLabel("Server address"))throw new AssertionError("private screen");
  System.out.println("15 contrôles TextFilter réussis");
 }
}
