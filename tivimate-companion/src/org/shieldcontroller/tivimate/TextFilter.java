package org.shieldcontroller.tivimate;
import java.util.Locale;
import java.util.regex.Pattern;
public final class TextFilter {
  private static final Pattern PRIVATE = Pattern.compile("(?i)(https?://|www\\.|[a-z0-9-]+\\.(?:com|net|org|tv|xyz|io)(?:/|:|\\b)|\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b|[^\\s]+@[^\\s]+|(?:password|passwd|token|username|api[_ -]?key)\\s*[:=])");
  public static String safe(CharSequence value) {
    if (value == null) return "";
    String s=value.toString().replaceAll("[\\r\\n\\t]+", " ").trim();
    if (s.length()>240 || PRIVATE.matcher(s).find()) return "";
    return s;
  }
  public static boolean sensitiveLabel(String s) {
    String v=s.toLowerCase(Locale.ROOT);
    return v.contains("mot de passe") || v.contains("password") || v.contains("username") || v.contains("identifiant") || v.contains("adresse du serveur") || v.contains("server address") || v.contains("url de") || v.contains("playlist url");
  }
}
