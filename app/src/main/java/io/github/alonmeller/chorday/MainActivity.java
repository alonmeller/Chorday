package io.github.alonmeller.chorday;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Rect;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.Uri;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The Android shell around the instrument. The instrument itself (sound, display, keys)
 * is the web app in assets/www, shown in a WebView. This class gives it what a web page
 * cannot do alone: MIDI over Wi-Fi, saving clips to the gallery, haptics, permissions.
 */
public class MainActivity extends Activity {

    private static final String TAG = "chorday";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final int REQ_MEDIA = 7;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;
    private Vibrator vibrator;
    private PermissionRequest pendingRequest;
    private long lastBack;
    private volatile int padLeft;
    private volatile int padTop;

    // MIDI over Wi-Fi
    private RtpMidi midi;
    private boolean midiWanted;
    private NsdManager nsd;
    private NsdManager.RegistrationListener nsdListener;
    private boolean advertised;
    private String advertisedName = "chorday";
    private String[] peerNames = new String[0];
    private ConnectivityManager.NetworkCallback networkCallback;

    // clip being saved
    private Uri videoUri;
    private OutputStream videoOut;
    private String videoMime = "video/mp4";
    private Uri lastVideo;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        nsd = (NsdManager) getSystemService(Context.NSD_SERVICE);

        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.body));
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.body));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        web.setWebViewClient(new Assets());
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(new Bridge(), "ChordayNative");
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        // Keep the instrument clear of the camera cut-out and any visible system bars.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l;
            int t;
            int r;
            int b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                l = i.left;
                t = i.top;
                r = i.right;
                b = i.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft();
                t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight();
                b = insets.getSystemWindowInsetBottom();
                DisplayCutout c = insets.getDisplayCutout();
                if (c != null) {
                    l = Math.max(l, c.getSafeInsetLeft());
                    t = Math.max(t, c.getSafeInsetTop());
                    r = Math.max(r, c.getSafeInsetRight());
                    b = Math.max(b, c.getSafeInsetBottom());
                }
            }
            v.setPadding(l, t, r, b);
            padLeft = l;
            padTop = t;
            return insets;
        });
        hideBars();
        // "selftest" is passed only by the build's emulator run
        web.loadUrl(getIntent().getBooleanExtra("selftest", false) ? HOME + "?selftest=1" : HOME);
    }

    @SuppressWarnings("deprecation")
    private void hideBars() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController c = window.getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    @Override
    protected void onPause() {
        toJs(message("pause"));
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideBars();
        toJs(message("resume"));
    }

    @Override
    protected void onDestroy() {
        setMidi(false);
        closeVideo(false);
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    // Playing near the screen edge must not throw you out of the app: back closes what
    // is open inside the instrument first, and leaving takes two presses.
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("window.chordayBack ? window.chordayBack() : false", value -> {
            if ("true".equals(value)) return;
            long now = System.currentTimeMillis();
            if (now - lastBack < 2000) {
                moveTaskToBack(true);
            } else {
                lastBack = now;
                Toast.makeText(this, R.string.back_again, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private static JSONObject message(String type) {
        JSONObject o = new JSONObject();
        try {
            o.put("type", type);
        } catch (JSONException e) {
            // cannot happen with a string key and value
        }
        return o;
    }

    private void toJs(JSONObject o) {
        final String script = "window.chordayNative && window.chordayNative(" + o + ")";
        ui.post(() -> {
            if (web != null) web.evaluateJavascript(script, null);
        });
    }

    // ---- the web app's files, served from inside the APK --------------------------

    private final class Assets extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if (!HOST.equals(uri.getHost()) || path == null || path.contains("..")) return refuse(403, "Blocked");
            if (path.equals("/")) path = "/index.html";
            try {
                InputStream in = getAssets().open("www" + path);
                String mime = mimeOf(path);
                WebResourceResponse r = new WebResourceResponse(mime, mime.startsWith("text/") || mime.endsWith("json") ? "utf-8" : null, in);
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                r.setResponseHeaders(headers);
                return r;
            } catch (IOException e) {
                return refuse(404, "Not Found");
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !HOST.equals(request.getUrl().getHost());
        }
    }

    private static WebResourceResponse refuse(int code, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", code, reason, new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeOf(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    // ---- microphone and camera for the page ----------------------------------------

    private final class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            ui.post(() -> {
                List<String> missing = new ArrayList<>();
                for (String p : permissionsFor(request.getResources())) {
                    if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
                }
                if (missing.isEmpty()) {
                    request.grant(request.getResources());
                    return;
                }
                if (pendingRequest != null) pendingRequest.deny();
                pendingRequest = request;
                requestPermissions(missing.toArray(new String[0]), REQ_MEDIA);
            });
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingRequest == request) pendingRequest = null;
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            Log.i(TAG, "js: " + m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
            return true;
        }
    }

    private static List<String> permissionsFor(String[] resources) {
        List<String> out = new ArrayList<>();
        for (String r : resources) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) out.add(Manifest.permission.RECORD_AUDIO);
            else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) out.add(Manifest.permission.CAMERA);
        }
        return out;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_MEDIA || pendingRequest == null) return;
        PermissionRequest request = pendingRequest;
        pendingRequest = null;
        List<String> granted = new ArrayList<>();
        for (String r : request.getResources()) {
            List<String> need = permissionsFor(new String[]{r});
            if (!need.isEmpty() && checkSelfPermission(need.get(0)) == PackageManager.PERMISSION_GRANTED) granted.add(r);
        }
        if (granted.isEmpty()) request.deny();
        else request.grant(granted.toArray(new String[0]));
    }

    // ---- what the page can ask Android to do ---------------------------------------

    private final class Bridge {
        @JavascriptInterface
        public void haptic(String kind) {
            if (vibrator == null) return;
            try {
                vibrator.vibrate(VibrationEffect.createPredefined("tick".equals(kind) ? VibrationEffect.EFFECT_TICK : VibrationEffect.EFFECT_CLICK));
            } catch (RuntimeException e) {
                // no vibrator, or the effect is not supported: silence is fine
            }
        }

        @JavascriptInterface
        public String appVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        @JavascriptInterface
        public void setBodyColor(final String hex) {
            ui.post(() -> {
                try {
                    int c = Color.parseColor(hex);
                    root.setBackgroundColor(c);
                    if (web != null) web.setBackgroundColor(c);
                } catch (IllegalArgumentException e) {
                    // not a colour: keep the current one
                }
            });
        }

        /** Vertical bands (in CSS px) where keys sit against the left and right screen edges. */
        @JavascriptInterface
        public void setEdgeZone(final double leftTop, final double leftBottom, final double rightTop, final double rightBottom) {
            ui.post(() -> {
                if (web == null) return;
                float d = getResources().getDisplayMetrics().density;
                int edge = Math.round(40 * d);
                List<Rect> rects = new ArrayList<>();
                rects.add(new Rect(0, Math.round((float) leftTop * d), edge, Math.round((float) leftBottom * d)));
                rects.add(new Rect(web.getWidth() - edge, Math.round((float) rightTop * d), web.getWidth(), Math.round((float) rightBottom * d)));
                web.setSystemGestureExclusionRects(rects);
            });
        }

        /** Where the page sits on the screen: "left,top" in pixels. */
        @JavascriptInterface
        public String insets() {
            return padLeft + "," + padTop;
        }

        @JavascriptInterface
        public void midiEnable(final boolean on) {
            ui.post(() -> setMidi(on));
        }

        @JavascriptInterface
        public void midiSend(String csv) {
            RtpMidi m = midi;
            if (m == null || csv == null || csv.isEmpty()) return;
            String[] parts = csv.split(",");
            byte[] bytes = new byte[parts.length];
            try {
                for (int i = 0; i < parts.length; i++) bytes[i] = (byte) Integer.parseInt(parts[i].trim());
            } catch (NumberFormatException e) {
                return;
            }
            m.send(bytes);
        }

        @JavascriptInterface
        public boolean videoBegin(String name, String mime) {
            closeVideo(false);
            try {
                ContentResolver resolver = getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Video.Media.DISPLAY_NAME, name);
                values.put(MediaStore.Video.Media.MIME_TYPE, mime);
                values.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/chorday");
                values.put(MediaStore.Video.Media.IS_PENDING, 1);
                videoUri = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values);
                if (videoUri == null) return false;
                videoOut = resolver.openOutputStream(videoUri);
                videoMime = mime;
                return videoOut != null;
            } catch (IOException | RuntimeException e) {
                Log.w(TAG, "could not start saving the clip", e);
                closeVideo(false);
                return false;
            }
        }

        @JavascriptInterface
        public boolean videoChunk(String base64) {
            if (videoOut == null) return false;
            try {
                videoOut.write(Base64.decode(base64, Base64.DEFAULT));
                return true;
            } catch (IOException | RuntimeException e) {
                Log.w(TAG, "could not write the clip", e);
                closeVideo(false);
                return false;
            }
        }

        @JavascriptInterface
        public boolean videoEnd() {
            return closeVideo(true);
        }

        @JavascriptInterface
        public void videoShare() {
            final Uri uri = lastVideo;
            if (uri == null) return;
            ui.post(() -> {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(videoMime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(send, null));
            });
        }
    }

    private synchronized boolean closeVideo(boolean keep) {
        boolean ok = false;
        try {
            if (videoOut != null) videoOut.close();
            if (videoUri != null) {
                ContentResolver resolver = getContentResolver();
                if (keep && videoOut != null) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Video.Media.IS_PENDING, 0);
                    resolver.update(videoUri, values, null, null);
                    lastVideo = videoUri;
                    ok = true;
                } else {
                    resolver.delete(videoUri, null, null);
                }
            }
        } catch (IOException | RuntimeException e) {
            Log.w(TAG, "could not finish the clip", e);
        }
        videoOut = null;
        videoUri = null;
        return ok;
    }

    // ---- MIDI over Wi-Fi ------------------------------------------------------------

    private final RtpMidi.Listener midiListener = new RtpMidi.Listener() {
        @Override
        public void onPeers(final String[] names) {
            ui.post(() -> {
                peerNames = names;
                pushMidiStatus();
            });
        }

        @Override
        public void onTransport(String kind, long atMillis) {
            JSONObject o = message("clock");
            try {
                o.put("kind", kind);
                o.put("at", atMillis);
            } catch (JSONException e) {
                return;
            }
            toJs(o);
        }

        @Override
        public void onBeat(int beat, double bpm, long atMillis) {
            JSONObject o = message("clock");
            try {
                o.put("kind", "beat");
                o.put("beat", beat);
                o.put("bpm", bpm);
                o.put("at", atMillis);
            } catch (JSONException e) {
                return;
            }
            toJs(o);
        }
    };

    private void setMidi(boolean on) {
        midiWanted = on;
        if (on && midi == null) {
            final RtpMidi m = new RtpMidi("chorday", midiListener);
            midi = m;
            new Thread(() -> {
                try {
                    final int port = m.start(5004);
                    ui.post(() -> {
                        if (midi == m) advertise(port);
                    });
                } catch (IOException e) {
                    Log.w(TAG, "could not open the MIDI ports", e);
                    ui.post(this::pushMidiStatus);
                }
            }, "chorday-midi-start").start();
            watchNetwork(true);
        } else if (!on && midi != null) {
            final RtpMidi m = midi;
            midi = null;
            stopAdvertising();
            watchNetwork(false);
            peerNames = new String[0];
            new Thread(m::stop, "chorday-midi-stop").start();
        }
        pushMidiStatus();
    }

    // Bonjour: lets the computer list the phone under "Directory".
    private void advertise(int port) {
        stopAdvertising();
        NsdServiceInfo info = new NsdServiceInfo();
        info.setServiceName("chorday");
        info.setServiceType("_apple-midi._udp");
        info.setPort(port);
        nsdListener = new NsdManager.RegistrationListener() {
            @Override
            public void onServiceRegistered(NsdServiceInfo registered) {
                final String name = registered.getServiceName();
                ui.post(() -> {
                    advertised = true;
                    advertisedName = name;
                    pushMidiStatus();
                });
            }

            @Override
            public void onRegistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {
                Log.w(TAG, "could not announce the MIDI session: " + errorCode);
                ui.post(() -> {
                    advertised = false;
                    pushMidiStatus();
                });
            }

            @Override
            public void onServiceUnregistered(NsdServiceInfo serviceInfo) {
            }

            @Override
            public void onUnregistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {
            }
        };
        try {
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, nsdListener);
        } catch (RuntimeException e) {
            Log.w(TAG, "could not announce the MIDI session", e);
            nsdListener = null;
        }
    }

    private void stopAdvertising() {
        advertised = false;
        if (nsdListener == null) return;
        try {
            nsd.unregisterService(nsdListener);
        } catch (RuntimeException e) {
            // it was never registered
        }
        nsdListener = null;
    }

    private void watchNetwork(boolean on) {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return;
        try {
            if (on && networkCallback == null) {
                networkCallback = new ConnectivityManager.NetworkCallback() {
                    @Override
                    public void onAvailable(Network network) {
                        ui.postDelayed(MainActivity.this::pushMidiStatus, 600);
                    }

                    @Override
                    public void onLost(Network network) {
                        ui.postDelayed(MainActivity.this::pushMidiStatus, 600);
                    }

                    @Override
                    public void onLinkPropertiesChanged(Network network, LinkProperties linkProperties) {
                        ui.post(MainActivity.this::pushMidiStatus);
                    }
                };
                cm.registerDefaultNetworkCallback(networkCallback);
            } else if (!on && networkCallback != null) {
                cm.unregisterNetworkCallback(networkCallback);
                networkCallback = null;
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "network watch", e);
        }
    }

    // The phone's own address on the local network, or "" when not on one.
    private String localAddress() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return "";
        try {
            Network network = cm.getActiveNetwork();
            if (network == null) return "";
            android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(network);
            if (caps == null || !(caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)
                    || caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET))) return "";
            LinkProperties props = cm.getLinkProperties(network);
            if (props == null) return "";
            for (LinkAddress a : props.getLinkAddresses()) {
                if (a.getAddress() instanceof Inet4Address) return a.getAddress().getHostAddress();
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "local address", e);
        }
        return "";
    }

    private void pushMidiStatus() {
        JSONObject o = message("midiStatus");
        try {
            o.put("enabled", midiWanted);
            o.put("ip", midiWanted ? localAddress() : "");
            o.put("name", advertisedName);
            o.put("advertised", advertised);
            o.put("port", midi != null ? midi.getPort() : 0);
            o.put("peers", new JSONArray(Arrays.asList(peerNames)));
        } catch (JSONException e) {
            return;
        }
        toJs(o);
    }
}
