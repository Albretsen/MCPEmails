const { withMainApplication } = require('expo/config-plugins');

// Android sends every request over one shared HTTP/2 connection. When a phone
// loses signal without the connection being closed, each retry went into the
// same dead one, and the app stayed offline until it was force-quit. A ping
// that gets no answer retires the connection, so the next request opens a new one.
//
// OkHttp also resends by itself what was on a connection that broke. An approve
// or deny may already have arrived, so whatever has a body is sent once. The
// app reads the account again and shows what the server says.
//
// React Native also keeps answers in a folder of the app, not encrypted. The app
// needs none of them twice, so it has no such folder, and an older one goes.
module.exports = function withConnectionCheck(config) {
  return withMainApplication(config, (mod) => {
    const application = mod.modResults;
    if (application.contents.includes('pingInterval')) return mod;
    const anchor = '    loadReactNative(this)';
    if (application.language !== 'kt' || !application.contents.includes(anchor)) {
      throw new Error('Check MainApplication.onCreate before setting up the connection check.');
    }
    application.contents = application.contents.replace(anchor, `    java.io.File(cacheDir, "http-cache").deleteRecursively()
    com.facebook.react.modules.network.OkHttpClientProvider.setOkHttpClientFactory {
      com.facebook.react.modules.network.OkHttpClientProvider.createClientBuilder(this, 0)
        .pingInterval(10, java.util.concurrent.TimeUnit.SECONDS)
        .addInterceptor { chain ->
          val request = chain.request()
          val body = request.body
          chain.proceed(if (body == null) request else request.newBuilder().method(request.method,
            object : okhttp3.RequestBody() {
              override fun contentType() = body.contentType()
              override fun contentLength() = body.contentLength()
              override fun isOneShot() = true
              override fun writeTo(sink: okio.BufferedSink) = body.writeTo(sink)
            }).build())
        }
        .build()
    }
${anchor}`);
    return mod;
  });
};
