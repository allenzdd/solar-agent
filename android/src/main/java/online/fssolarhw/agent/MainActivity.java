package online.fssolarhw.agent;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Scanner;

public final class MainActivity extends Activity {
    private static final String HOST = "fssolarhw.online";
    private static final String APP_ORIGIN = "https://" + HOST;
    private static final String APP_URL = APP_ORIGIN + "/app/";
    private static final String VOICE_URL = "solar-agent://voice";
    private static final int CHOOSE_FILE = 1;
    private static final int TAKE_PHOTO = 2;
    private static final int RECORD_VOICE = 3;
    private static final int BACKGROUND = 0xff101725;
    private static final int WHITE = Color.WHITE;
    private static final int SECONDARY = 0xffb6c5df;

    private FrameLayout root;
    private WebView webView;
    private ProgressBar progress;
    private LinearLayout errorPanel;
    private boolean pageFailed;
    private boolean handlingBack;
    private boolean lightTheme;
    private int safeTop;
    private int safeBottom;
    private String appShellScript;
    private ValueCallback<Uri[]> fileResult;
    private Uri cameraPhoto;
    private OfflineVoice voice;
    private WebMessagePort appearancePort;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try (InputStream asset = getAssets().open("app-shell.js");
             Scanner source = new Scanner(asset, "UTF-8")) {
            appShellScript = source.useDelimiter("\\A").next();
        } catch (IOException error) {
            throw new IllegalStateException("Missing app shell", error);
        }
        root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        voice = new OfflineVoice(this, this::insertVoiceText);
        applyWindowInsets();
        createWebView();

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        root.addView(progress, new FrameLayout.LayoutParams(-1, dp(3), Gravity.TOP));
        createErrorPanel();
        setContentView(root);
        root.requestApplyInsets();

        if (state != null) cameraPhoto = state.getParcelable("cameraPhoto");
        if (state == null || webView.restoreState(state) == null) loadApp();
    }

    private void applyWindowInsets() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams attributes = getWindow().getAttributes();
            attributes.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attributes);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        root.setOnApplyWindowInsetsListener((view, windowInsets) -> {
            int left, top, right, bottom, keyboard;
            if (Build.VERSION.SDK_INT >= 30) {
                Insets safe = windowInsets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout());
                left = safe.left;
                top = safe.top;
                right = safe.right;
                bottom = safe.bottom;
                keyboard = windowInsets.getInsets(WindowInsets.Type.ime()).bottom;
            } else {
                left = windowInsets.getSystemWindowInsetLeft();
                top = windowInsets.getSystemWindowInsetTop();
                right = windowInsets.getSystemWindowInsetRight();
                bottom = windowInsets.getStableInsetBottom();
                keyboard = windowInsets.getSystemWindowInsetBottom();
            }
            boolean keyboardVisible = keyboard > bottom;
            view.setPadding(left, 0, right, keyboardVisible ? keyboard : 0);
            float density = getResources().getDisplayMetrics().density;
            int topDp = (int) Math.ceil(top / density);
            int bottomDp = keyboardVisible ? 0 : (int) Math.ceil(bottom / density);
            if (safeTop != topDp || safeBottom != bottomDp) {
                safeTop = topDp;
                safeBottom = bottomDp;
                if (webView != null && isAppPage(webView.getUrl())) {
                    webView.evaluateJavascript(insetsScript(), null);
                }
            }
            return windowInsets;
        });
    }

    private String insetsScript() {
        return "window.solarAndroidInsets && window.solarAndroidInsets("
                + safeTop + "," + safeBottom + ");";
    }

    private void applyAppearance(boolean light) {
        lightTheme = light;
        root.setBackgroundColor(light ? 0xfff2f6fc : BACKGROUND);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (controller != null) controller.setSystemBarsAppearance(light ? flags : 0, flags);
        } else {
            View decor = getWindow().getDecorView();
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            decor.setSystemUiVisibility((decor.getSystemUiVisibility() & ~flags) | (light ? flags : 0));
        }
    }

    private void connectAppearance(WebView view) {
        if (appearancePort != null || isDestroyed() || view != webView || !isAppPage(view.getUrl())) return;
        WebMessagePort[] ports = view.createWebMessageChannel();
        appearancePort = ports[0];
        appearancePort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (port != appearancePort || pageFailed || !isAppPage(view.getUrl())) return;
                if ("light".equals(message.getData())) applyAppearance(true);
                else if ("dark".equals(message.getData())) applyAppearance(false);
            }
        });
        view.postWebMessage(new WebMessage("solar-appearance", new WebMessagePort[] {ports[1]}),
                Uri.parse(APP_ORIGIN));
    }

    private void disconnectAppearance() {
        if (appearancePort != null) {
            appearancePort.close();
            appearancePort = null;
        }
    }

    private void createWebView() {
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.setWebViewClient(new AppNavigation());
        webView.setWebChromeClient(new AppChrome());
        root.addView(webView, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private void createErrorPanel() {
        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(Gravity.CENTER);
        errorPanel.setPadding(dp(32), dp(24), dp(32), dp(24));
        errorPanel.setBackgroundColor(BACKGROUND);
        addErrorText(R.string.loading_failed, 24, WHITE, 0);
        addErrorText(R.string.loading_failed_detail, 15, SECONDARY, 10);
        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(view -> loadApp());
        LinearLayout.LayoutParams buttonLayout = new LinearLayout.LayoutParams(-2, -2);
        buttonLayout.topMargin = dp(18);
        errorPanel.addView(retry, buttonLayout);
        errorPanel.setVisibility(View.GONE);
        root.addView(errorPanel, new FrameLayout.LayoutParams(-1, -1));
    }

    private void addErrorText(int message, int size, int color, int topMargin) {
        TextView text = new TextView(this);
        text.setText(message);
        text.setTextSize(size);
        text.setTextColor(color);
        text.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, -2);
        layout.topMargin = dp(topMargin);
        errorPanel.addView(text, layout);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void loadApp() {
        pageFailed = false;
        errorPanel.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        progress.setVisibility(View.VISIBLE);
        webView.loadUrl(APP_URL);
    }

    private void showPageError() {
        pageFailed = true;
        voice.cancel();
        applyAppearance(false);
        progress.setVisibility(View.GONE);
        webView.setVisibility(View.INVISIBLE);
        errorPanel.setVisibility(View.VISIBLE);
    }

    private static boolean isAppPage(String url) {
        return url != null && isAppPage(Uri.parse(url));
    }

    private static boolean isAppPage(Uri url) {
        if (!"https".equals(url.getScheme()) || !HOST.equalsIgnoreCase(url.getHost())
                || url.getUserInfo() != null || (url.getPort() != -1 && url.getPort() != 443)) {
            return false;
        }
        String path = url.getEncodedPath();
        return "/".equals(path) || "/app".equals(path) || "/app/".equals(path)
                || "/index.html".equals(path);
    }

    private final class AppNavigation extends WebViewClient {
        @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
            disconnectAppearance();
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!request.isForMainFrame()) return false;
            if (VOICE_URL.equals(uri.toString())) {
                if (!pageFailed && isAppPage(view.getUrl()) && request.hasGesture()) startVoiceInput();
                return true;
            }
            if (isAppPage(uri)) return false;

            String scheme = uri.getScheme();
            if ("https".equals(scheme) || "http".equals(scheme)
                    || "mailto".equals(scheme) || "tel".equals(scheme)) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                    notifyUser(R.string.no_link_handler);
                }
            }
            return true;
        }

        @Override public void onPageCommitVisible(WebView view, String url) {
            installAppShell(view, url);
        }

        @Override public void onPageFinished(WebView view, String url) {
            installAppShell(view, url);
        }

        private void installAppShell(WebView view, String url) {
            if (!pageFailed && isAppPage(url)) {
                view.evaluateJavascript(appShellScript + "\n" + insetsScript(),
                        ignored -> connectAppearance(view));
            }
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request,
                                             WebResourceError error) {
            if (request.isForMainFrame()) showPageError();
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                                 WebResourceResponse response) {
            if (request.isForMainFrame()) showPageError();
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            disconnectAppearance();
            root.removeView(view);
            view.destroy();
            fileResult = null;
            handlingBack = false;
            createWebView();
            showPageError();
            return true;
        }
    }

    private final class AppChrome extends WebChromeClient {
        @Override public void onProgressChanged(WebView view, int value) {
            progress.setProgress(value);
            progress.setVisibility(pageFailed || value == 100 ? View.GONE : View.VISIBLE);
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                   FileChooserParams params) {
            if (!isAppPage(view.getUrl()) || fileResult != null) {
                callback.onReceiveValue(null);
                return true;
            }
            fileResult = callback;
            if (params.isCaptureEnabled() && acceptsPhoto(params) && openCamera()) return true;
            try {
                Intent picker = params.createIntent();
                picker.setAction(Intent.ACTION_OPEN_DOCUMENT);
                picker.addCategory(Intent.CATEGORY_OPENABLE);
                startActivityForResult(picker, CHOOSE_FILE);
            } catch (ActivityNotFoundException ignored) {
                finishFileChoice(null);
                notifyUser(R.string.no_file_picker);
            }
            return true;
        }
    }

    private static boolean acceptsPhoto(WebChromeClient.FileChooserParams params) {
        for (String type : params.getAcceptTypes()) {
            if (type.startsWith("image/")) return true;
        }
        return false;
    }

    private boolean openCamera() {
        try {
            cameraPhoto = CameraPhotos.prepare(this);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraPhoto);
            intent.setClipData(ClipData.newRawUri("photo", cameraPhoto));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            startActivityForResult(intent, TAKE_PHOTO);
            return true;
        } catch (ActivityNotFoundException | IOException | SecurityException ignored) {
            clearCameraPhoto(false);
            return false;
        }
    }

    private Uri clearCameraPhoto(boolean keep) {
        Uri result = cameraPhoto;
        cameraPhoto = null;
        if (result == null) return null;
        revokeUriPermission(result, Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        java.io.File photo = CameraPhotos.getPhoto(this, result);
        if (keep && photo.length() > 0) return result;
        photo.delete();
        return null;
    }

    private void finishFileChoice(Uri[] files) {
        ValueCallback<Uri[]> callback = fileResult;
        fileResult = null;
        if (callback != null) callback.onReceiveValue(files);
    }

    private void startVoiceInput() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            voice.open(lightTheme);
        } else {
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, RECORD_VOICE);
        }
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        if (request != RECORD_VOICE) return;
        if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) {
            if (!pageFailed && isAppPage(webView.getUrl())) voice.open(lightTheme);
        } else {
            notifyUser(R.string.voice_permission);
        }
    }

    private void insertVoiceText(String transcript) {
        if (!pageFailed && isAppPage(webView.getUrl())) {
            webView.evaluateJavascript("window.solarAndroidVoiceResult && window.solarAndroidVoiceResult("
                    + JSONObject.quote(transcript) + ");", null);
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        switch (request) {
            case TAKE_PHOTO:
                Uri photo = clearCameraPhoto(result == RESULT_OK && fileResult != null);
                finishFileChoice(photo == null ? null : new Uri[] { photo });
                break;
            case CHOOSE_FILE:
                Uri[] files = WebChromeClient.FileChooserParams.parseResult(result, data);
                ArrayList<Uri> readable = new ArrayList<>();
                if (files != null) {
                    for (Uri file : files) {
                        if (file != null && "content".equals(file.getScheme())
                                && !CameraPhotos.AUTHORITY.equals(file.getAuthority())
                                && checkUriPermission(file, Process.myPid(), Process.myUid(),
                                        Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED) {
                            readable.add(file);
                        }
                    }
                }
                finishFileChoice(readable.isEmpty() ? null : readable.toArray(new Uri[0]));
                break;
            default:
                break;
        }
    }

    @Override public void onBackPressed() {
        if (pageFailed || !isAppPage(webView.getUrl())) {
            super.onBackPressed();
            return;
        }
        if (handlingBack) return;
        handlingBack = true;
        webView.evaluateJavascript("window.solarAndroidBack && window.solarAndroidBack()", result -> {
            handlingBack = false;
            if (isFinishing() || isDestroyed() || "true".equals(result)) return;
            if (webView.canGoBack()) webView.goBack();
            else super.onBackPressed();
        });
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        webView.saveState(state);
        state.putParcelable("cameraPhoto", cameraPhoto);
        super.onSaveInstanceState(state);
    }

    private void notifyUser(int message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    @Override protected void onStop() {
        voice.cancel();
        super.onStop();
    }

    @Override protected void onDestroy() {
        voice.close();
        disconnectAppearance();
        finishFileChoice(null);
        root.removeView(webView);
        webView.destroy();
        super.onDestroy();
    }
}
