package com.pipelinegen.auth;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;

final class GitHubAppJwt {
    private static final Base64.Encoder BASE64_URL = Base64.getUrlEncoder().withoutPadding();
    private static final byte[] RSA_KEY_HEADER = HexFormat.of().parseHex("020100300d06092a864886f70d0101010500");

    private GitHubAppJwt() {
    }

    static PrivateKey loadKey(Path path) {
        try (var input = Files.newInputStream(path)) {
            byte[] pemBytes = input.readNBytes(16_385);
            if (pemBytes.length > 16_384) throw new IllegalArgumentException();
            String pem = new String(pemBytes, StandardCharsets.US_ASCII).strip();
            boolean rsa = pem.startsWith("-----BEGIN RSA PRIVATE KEY-----");
            String type = rsa ? "RSA PRIVATE KEY" : "PRIVATE KEY";
            byte[] key = Base64.getDecoder().decode(pem
                    .replace("-----BEGIN " + type + "-----", "")
                    .replace("-----END " + type + "-----", "")
                    .replaceAll("\\s", ""));
            return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(rsa ? pkcs8(key) : key));
        } catch (IOException | GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalArgumentException("Не удалось прочитать RSA-ключ GitHub App (PEM)");
        }
    }

    static String sign(String clientId, PrivateKey key, Instant now) {
        String header = encode("{\"alg\":\"RS256\",\"typ\":\"JWT\"}");
        String payload = encode("{\"iss\":\"%s\",\"iat\":%d,\"exp\":%d}".formatted(
                clientId, now.minusSeconds(60).getEpochSecond(), now.plusSeconds(540).getEpochSecond()));
        String unsigned = header + "." + payload;
        try {
            Signature signature = Signature.getInstance("SHA256withRSA");
            signature.initSign(key);
            signature.update(unsigned.getBytes(StandardCharsets.US_ASCII));
            return unsigned + "." + BASE64_URL.encodeToString(signature.sign());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Не удалось подписать запрос GitHub App");
        }
    }

    private static String encode(String data) {
        return BASE64_URL.encodeToString(data.getBytes(StandardCharsets.US_ASCII));
    }

    private static byte[] pkcs8(byte[] key) {
        var body = new ByteArrayOutputStream();
        body.writeBytes(RSA_KEY_HEADER);
        body.writeBytes(der(0x04, key));
        return der(0x30, body.toByteArray());
    }

    private static byte[] der(int tag, byte[] body) {
        var encoded = new ByteArrayOutputStream();
        encoded.write(tag);
        int length = body.length;
        if (length < 128) {
            encoded.write(length);
        } else if (length < 256) {
            encoded.write(0x81);
            encoded.write(length);
        } else {
            encoded.write(0x82);
            encoded.write(length >>> 8);
            encoded.write(length & 0xFF);
        }
        encoded.writeBytes(body);
        return encoded.toByteArray();
    }
}
