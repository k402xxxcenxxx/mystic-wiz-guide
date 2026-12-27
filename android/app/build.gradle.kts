plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "wiz.hint"
    compileSdk = 35
    defaultConfig {
        applicationId = "wiz.hint"
        minSdk = 28
        targetSdk = 35
        versionCode = 3
        versionName = "0.2.1"
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".debug"  // lives next to the real one
            ndk { abiFilters += listOf("x86_64", "arm64-v8a") }
        }
        release {
            ndk { abiFilters += "arm64-v8a" }
            signingConfig = signingConfigs.getByName("debug")  // shortcut: signed with this computer's debug key, make a real key before giving the app to others
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}

dependencies { implementation("com.google.mlkit:text-recognition-chinese:16.0.1") }  // the model is in the app: nothing is sent anywhere
