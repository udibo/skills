# Spring Boot

**Versions** · `com.udibo:udibo-oauth2-bom` 0.11.0 with the servlet module and spring-boot-starter, Spring Boot 4.2.0. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, java/docs/guides, run-a-local-identity-provider.md, add-sign-in.md and protect-an-api.md, with spring-boot.md.
Adapt the relevant excerpt to the existing routes, models and server configuration.
Replace sample origins, scope names and paths with the registered values.

## Local provider

Use the HTTPS settings below in deployed applications. In a separate
development configuration with a fixed issuer on literal loopback, both
the client and the JWKS reader need
`.allowLoopbackHttp(true).allowPrivateNetwork(true)` before `.build()`.
Both are off by default. Use this only with the specific local test
issuer and trusted local metadata, never a URL taken from the request.
Use a dedicated test browser, HTTP only on loopback, and HTTPS with secure
cookies for deployment. The servlet registers its own session and logout
endpoints. Keep the existing public and API mappings separate.

## Browser sign-in

Use `com.udibo.oauth2.servlet.BffServlet` in the existing servlet context.
Use a dedicated high-entropy request key shared across instances. Replace
the in-memory session store for deployment.

```java
import com.udibo.oauth2.DirectClient;
import com.udibo.oauth2.Secret;
import com.udibo.oauth2.bff.Bff;
import com.udibo.oauth2.bff.EncryptedCookieAuthRequestStorage;
import com.udibo.oauth2.bff.MemorySessionStore;
import com.udibo.oauth2.servlet.BffServlet;
import jakarta.servlet.ServletContext;
import jakarta.servlet.ServletRegistration;

public final class SignIn {
  public static Bff bff() {
    DirectClient client =
        DirectClient.builder(required("AUTH_CLIENT_ID"))
            .issuer(required("AUTH_ISSUER"))
            .clientSecret(Secret.of(required("AUTH_CLIENT_SECRET")))
            .build();
    EncryptedCookieAuthRequestStorage pending =
        EncryptedCookieAuthRequestStorage.builder(Secret.of(required("AUTH_REQUEST_SECRET")))
            .build();
    return Bff.builder(client, required("AUTH_CALLBACK_URL"), MemorySessionStore.create(), pending)
        .scope("openid profile read")
        .defaultReturnTo("/")
        .build();
  }

  public static void register(ServletContext context, Bff bff) {
    ServletRegistration.Dynamic servlet = context.addServlet("bff", new BffServlet(bff));
    servlet.addMapping(BffServlet.urlPatterns(bff).toArray(String[]::new));
  }

  private static String required(String name) {
    String value = System.getenv(name);
    if (value == null) {
      throw new IllegalStateException("missing " + name);
    }
    return value;
  }
}
```

## Protected API

Configure the Udibo starter with the trusted metadata and registered API
identifier. Limit the bearer chain to the API. Keep browser authentication
and CSRF in place on the page chain. Order the API matcher first.

```properties
udibo.oauth2.resource-server.issuer=https://auth.example.com
udibo.oauth2.resource-server.audience=https://api.example.com
```

```java
@Bean
@Order(1)
SecurityFilterChain api(HttpSecurity http, ResourceServer<?, ?> server) throws Exception {
  return http.securityMatcher("/notes")
      .authorizeHttpRequests(r -> r.anyRequest().access(UdiboAuthorization.scope(server, "notes:read")))
      .with(new UdiboResourceServerConfigurer(), Customizer.withDefaults())
      .build();
}
```

Read `OAuth2TokenAuthentication.token()` in the controller and enforce the user and record policy.

### Servlet filter without the security starter

If the app includes just the servlet adapter, register this filter through
the servlet context or the existing Spring Boot FilterRegistrationBean.
Set the exact protected mapping and replace the example scope.

```java
import com.udibo.oauth2.Client;
import com.udibo.oauth2.JwksTokenReader;
import com.udibo.oauth2.RequireConditions;
import com.udibo.oauth2.ResourceServer;
import com.udibo.oauth2.Scope;
import com.udibo.oauth2.User;
import com.udibo.oauth2.servlet.OAuth2Filter;
import jakarta.servlet.FilterRegistration;
import jakarta.servlet.ServletContext;

public final class ApiFilter {
  public record ApiClient(String id) implements Client {}

  public record ApiUser(String id) implements User {}

  public static void register(ServletContext context) {
    JwksTokenReader<ApiClient, ApiUser> reader =
        JwksTokenReader.<ApiClient, ApiUser>builder(
                "https://auth.example.com", "https://api.example.com")
            .client(claims -> claims.get("client_id") instanceof String id ? new ApiClient(id) : null)
            // A client-credentials token names the client as its subject.
            .user(
                claims ->
                    claims.get("sub") instanceof String sub && !sub.equals(claims.get("client_id"))
                        ? new ApiUser(sub)
                        : null)
            .build();
    ResourceServer<ApiClient, ApiUser> server =
        ResourceServer.builder(reader).realm("Example API").build();
    OAuth2Filter<ApiClient, ApiUser> filter =
        OAuth2Filter.builder(server)
            .require(RequireConditions.builder().scope(Scope.of("profile")).build())
            .build();
    FilterRegistration.Dynamic registration = context.addFilter("oauth2", filter);
    registration.addMappingForUrlPatterns(null, false, "/api/*");
  }

  private ApiFilter() {}
}
```

## Check the boundary

Start with a fresh browser and an invented user on a local issuer. Follow login
and the exact registered callback, reload the protected page and sign out.
Confirm the next request cannot read it. Keep state, S256 PKCE and CSRF
checks enabled. Preserve any nonce validation. Use shared durable stores in production. Keep tokens and all
private settings on the server.

For the API, use an access token intended for this resource. Check 401 with a
Bearer challenge for a missing, invalid, expired or wrong-audience token, 403
for insufficient scope and success for a permitted request. Check record
ownership and tenant membership separately. A valid session alone grants no
access to a bearer-only route.
