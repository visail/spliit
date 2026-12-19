package top.visail.flat;

import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

final class Api {
  static final String HOST = Flavor.ORIGIN;
  static final String KEY = "ledger-cookie-v1";
  static final int FLAGS = Base64.NO_WRAP;
  final SharedPreferences prefs;
  final boolean background;

  Api(Context c) {
    this(c, false);
  }

  Api(Context c, boolean background) {
    this.background = background;
    prefs = c.getSharedPreferences("session", Context.MODE_PRIVATE);
  }

  static class Refused extends Exception {
    final int code;

    Refused(int c) {
      code = c;
    }
  }

  static JSONObject obj(Object... a) {
    JSONObject o = new JSONObject();
    try {
      for (int i = 0; i < a.length; i += 2) o.put((String) a[i], a[i + 1]);
    } catch (JSONException e) {
      throw new IllegalArgumentException();
    }
    return o;
  }

  private SecretKey key() throws Exception {
    KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
    ks.load(null);
    if (ks.containsAlias(KEY)) return (SecretKey) ks.getKey(KEY, null);
    KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
    gen.init(
        new KeyGenParameterSpec.Builder(
                KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
    return gen.generateKey();
  }

  void clear() {
    prefs.edit().remove("iv").remove("sealed").remove("logoutPending").commit();
  }

  boolean signed() {
    return prefs.contains("sealed");
  }

  private void save(String value) throws Exception {
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(Cipher.ENCRYPT_MODE, key());
    c.updateAAD(HOST.getBytes(StandardCharsets.UTF_8));
    byte[] bytes = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
    if (!prefs
        .edit()
        .putString("iv", Base64.encodeToString(c.getIV(), FLAGS))
        .putString("sealed", Base64.encodeToString(bytes, FLAGS))
        .commit()) throw new IOException();
  }

  private String cookie() throws Exception {
    try {
      Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
      c.init(
          Cipher.DECRYPT_MODE,
          key(),
          new GCMParameterSpec(128, Base64.decode(prefs.getString("iv", ""), FLAGS)));
      c.updateAAD(HOST.getBytes(StandardCharsets.UTF_8));
      return new String(
          c.doFinal(Base64.decode(prefs.getString("sealed", ""), FLAGS)), StandardCharsets.UTF_8);
    } catch (Exception e) {
      if (!background) clear();
      throw new Refused(401);
    }
  }

  static class Upgrade extends IOException {}

  boolean compatible;

  private void checkServer() throws Exception {
    HttpsURLConnection c =
        (HttpsURLConnection) new URL(HOST + "/capabilities").openConnection(Proxy.NO_PROXY);
    try {
      c.setInstanceFollowRedirects(false);
      c.setUseCaches(false);
      c.setConnectTimeout(10000);
      c.setReadTimeout(10000);
      int status = c.getResponseCode();
      if (status == 404) throw new Upgrade();
      if (status != 200) throw new IOException();
      try (InputStream in = c.getInputStream()) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        for (int b; (b = in.read()) != -1; ) {
          if (bytes.size() > 512) throw new IOException();
          bytes.write(b);
        }
        if (!new JSONObject(bytes.toString("UTF-8")).optBoolean("flexibleSettlement"))
          throw new Upgrade();
      }
      compatible = true;
    } finally {
      c.disconnect();
    }
  }

  JSONObject request(String op, JSONObject body) throws Exception {
    if (background && !op.equals("mobileHome")) throw new IOException();
    if (!compatible && !op.equals("logout")) checkServer();
    body.put("op", op);
    HttpsURLConnection h =
        (HttpsURLConnection) new URL(HOST + "/api").openConnection(Proxy.NO_PROXY);
    try {
      h.setInstanceFollowRedirects(false);
      h.setUseCaches(false);
      h.setConnectTimeout(12000);
      h.setReadTimeout(24000);
      h.setRequestMethod("POST");
      h.setDoOutput(true);
      h.setRequestProperty("Origin", HOST);
      h.setRequestProperty("Content-Type", "application/json");
      h.setRequestProperty("Cache-Control", "no-store");
      if (signed() && !op.equals("login")) h.setRequestProperty("Cookie", cookie());
      byte[] input = body.toString().getBytes(StandardCharsets.UTF_8);
      h.setFixedLengthStreamingMode(input.length);
      try (OutputStream out = h.getOutputStream()) {
        out.write(input);
      } finally {
        Arrays.fill(input, (byte) 0);
      }
      int status = h.getResponseCode();
      if (status == 401 && !background) clear();
      if (status != 200) throw new Refused(status);
      if (h.getContentType() == null || !h.getContentType().startsWith("application/json"))
        throw new IOException();
      StringBuilder raw = new StringBuilder();
      try (Reader in = new InputStreamReader(h.getInputStream(), StandardCharsets.UTF_8)) {
        char[] buf = new char[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
          raw.append(buf, 0, n);
          if (raw.length() > 16000000) throw new IOException();
        }
      }
      JSONObject result = new JSONObject(raw.toString());
      if (op.equals("login") || op.equals("change")) {
        String value = h.getHeaderField("Set-Cookie");
        if (value == null
            || !value.matches("aa=[a-f0-9]{64};.*")
            || !value.contains("Secure")
            || !value.contains("HttpOnly")
            || !value.contains("SameSite=Strict")) throw new IOException();
        save(value.split(";", 2)[0]);
      }
      if (op.equals("logout")) clear();
      return result;
    } finally {
      h.disconnect();
    }
  }
}
