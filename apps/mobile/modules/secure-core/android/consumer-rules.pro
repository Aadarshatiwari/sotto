# These libraries are called from native code by name, so R8 must not rename or remove them.
-keep class org.signal.libsignal.** { *; }
-keep class net.zetetic.database.** { *; }
-keep class com.goterl.lazysodium.** { *; }
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-dontwarn java.awt.**
-dontwarn org.signal.libsignal.**
