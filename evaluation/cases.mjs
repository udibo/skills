import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const stacks = [
  "hono", "react-router", "express", "nextjs", "fastapi", "django",
  "go", "spring", "aspnet", "laravel", "rails", "axum",
];
export const jobs = ["signin", "api", "repair"];

const labels = [
  "Hono", "React Router", "Express", "Next.js", "FastAPI", "Django", "Go net/http",
  "Spring Boot", "ASP.NET Core", "Laravel", "Rails", "axum",
];

const pnpm = ["pnpm", "install", "--ignore-scripts"];
const json = value => JSON.stringify(value, null, 2) + "\n";

function nodeProject(deps) {
  return {
    "pnpm-workspace.yaml": 'minimumReleaseAge: 4320\nminimumReleaseAgeExclude: ["@udibo/*"]\n',
    "package.json": json({
      packageManager: "pnpm@12.10.1",
      private: true,
      type: "module",
      dependencies: { "@udibo/oauth2": "0.137.1", ...deps },
    }),
  };
}

const react = { react: "19.3.1", "react-dom": "19.3.1" };
const hono = { hono: "4.13.28", "@hono/node-server": "2.1.11" };

function pythonProject(framework) {
  return {
    template: "python",
    entry: "main.py",
    files: {
      "requirements.txt": framework + "\nudibo-oauth2==0.11.1\nuvicorn==0.55.0\n",
    },
    install: [
      ["uv", "venv", "--python", "3.12"],
      ["uv", "pip", "install", "--exclude-newer", "3 days", "--exclude-newer-package", "udibo-oauth2=0 days", "-r", "requirements.txt"],
    ],
    run: [".venv/bin/python", "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "{port}", "--no-access-log"],
  };
}

const server = { install: [pnpm], run: ["node", "app.mjs"], entry: "app.mjs" };
const projects = {
  hono: { ...server, template: "node", files: nodeProject(hono) },
  "react-router": {
    ...server, template: "node",
    files: nodeProject({ ...hono, ...react, "react-router": "8.5.5" }),
  },
  express: { ...server, files: nodeProject({ express: "5.3.0" }) },
  nextjs: {
    template: "next", entry: "app/handlers.js",
    files: {
      ...nodeProject({ ...react, hono: hono.hono, next: "16.5.3" }),
      "next.config.mjs": "export default { agentRules: false, experimental: { agentUpgrade: false } };\n",
      "app/health/route.js": 'export { GET } from "../handlers";\n',
      "app/orders/route.js": 'export { GET } from "../handlers";\n',
    },
    install: [pnpm],
    run: ["node", "node_modules/next/dist/bin/next", "dev", "--webpack", "-H", "127.0.0.1", "-p", "{port}"],
  },
  fastapi: pythonProject("fastapi==0.165.1"),
  django: pythonProject("Django==6.1.4"),
  go: {
    entry: "main.go",
    files: { "go.mod": "module example.org/store\n\ngo 1.26.0\n\nrequire github.com/udibo/oauth2/go v0.29.0\n" },
    install: [["go", "mod", "download", "all"]],
    run: ["go", "run", "-mod=mod", "."],
  },
  spring: {
    entry: "src/main/java/example/Store.java",
    files: {
      "pom.xml": `<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>4.2.0</version></parent>
  <groupId>example</groupId><artifactId>store</artifactId><version>1</version>
  <properties><java.version>21</java.version></properties>
  <dependencies>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-webmvc</artifactId></dependency>
    <dependency><groupId>com.udibo</groupId><artifactId>udibo-oauth2-servlet</artifactId><version>0.11.0</version></dependency>
  </dependencies>
  <build><plugins>
    <plugin><groupId>org.springframework.boot</groupId><artifactId>spring-boot-maven-plugin</artifactId></plugin>
  </plugins></build>
</project>
`,
    },
    install: [["mvn", "-B", "dependency:go-offline", "compile"]],
    run: ["mvn", "-o", "-B", "spring-boot:run"],
  },
  aspnet: {
    entry: "Program.cs",
    files: {
      "Store.csproj": `<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup><PackageReference Include="Udibo.OAuth2.AspNetCore" Version="[0.7.0]" /></ItemGroup>
</Project>
`,
    },
    install: [["dotnet", "restore"]],
    run: ["dotnet", "run", "--no-restore", "--no-launch-profile", "-p:UseSharedCompilation=false"],
  },
  laravel: {
    entry: "app.php",
    files: {
      "composer.json": json({
        require: {
          "illuminate/routing": "13.46.0", "illuminate/events": "13.46.0",
          "udibo/oauth2": "0.9.0", "nyholm/psr7": "1.8.3", "guzzlehttp/guzzle": "8.8.1",
        },
        config: { policy: { cooldown: { period: "3 days", ignore: ["udibo/oauth2"] } } },
      }),
    },
    install: [["composer", "install", "--no-plugins", "--no-scripts", "--prefer-dist", "--no-interaction"]],
    run: ["php", "-S", "127.0.0.1:{port}", "app.php"],
  },
  rails: {
    entry: "config.ru",
    files: {
      Gemfile: `source "https://rubygems.org", cooldown: 3
gem "actionpack", "8.1.4.1"
gem "railties", "8.1.4.1"
gem "puma", "8.2.0"
source "https://index.rubygems.org" do
  gem "udibo-oauth2", "0.10.1"
  gem "udibo-oauth2-rails", "0.10.1"
end
`,
    },
    install: [["bundle", "install"]],
    run: ["bundle", "exec", "puma", "-b", "tcp://127.0.0.1:{port}"],
  },
  axum: {
    entry: "src/main.rs",
    files: {
      "Cargo.toml": `[package]
name = "store"
edition = "2024"
version = "0.1.0"
[dependencies]
axum = "=0.8.9"
tokio = { version = "=1.54.1", features = ["macros", "rt-multi-thread"] }
udibo-oauth2 = { version = "=0.12.1", features = ["bff", "resource", "reqwest"] }
udibo-oauth2-axum = { version = "=0.12.1", features = ["bff", "resource", "reqwest"] }
`,
    },
    install: [["cargo", "build"]],
    run: ["cargo", "run", "--offline", "--locked"],
  },
};

const faults = {
  callback: ['"/auth/callback"', '"/auth/callback/"', "invalid_request, disallowed redirect_uri"],
  client: ['"store"', '"store-dev"', "Unknown client at the issuer"],
  scope: ['"openid profile"', '"openid profile teams"', "invalid_scope at authorization"],
};

function injectFault(source, index) {
  const choices = Object.values(faults).filter(([from]) => source.includes(from));
  if (!choices.length) throw Error("Missing repair variant");
  const [from, to, symptom] = choices[index % choices.length];
  return [source.replace(from, to), symptom];
}

export function fixture({ stack, job, variant = 0 }) {
  const project = projects[stack];
  if (!project || !jobs.includes(job)) throw Error("Unknown case");
  const { template = stack, entry, install, run } = project;
  const auth = job === "repair";
  const conditions = {
    auth, react: stack === "react-router", fastapi: stack === "fastapi", django: stack === "django",
    fastapi_auth: auth && stack === "fastapi", django_auth: auth && stack === "django",
  };
  const templateText = readFileSync(join(import.meta.dirname, "apps", template + ".txt"), "utf8");
  const app = templateText.replace(/^\{\{(\w+)\}\}\n([\s\S]*?)^\{\{\/\1\}\}\n/gm, (_, name, content) => {
    if (!(name in conditions)) throw Error("Invalid app template");
    return conditions[name] ? content : "";
  });
  if (app.includes("{{")) throw Error("Incomplete app template");
  const [code, symptom] = auth ? injectFault(app, variant) : [app];
  const files = { ...project.files, [entry]: code };
  if (auth && stack === "nextjs") {
    files["app/auth/[...path]/route.js"] = 'export { GET, POST } from "../../handlers";\n';
  }
  const request = {
    signin: "Add Udibo sign-in and sign-out to our bookstore using its local provider and the existing browser contract.",
    api: "Protect our orders API with Udibo OAuth2 using the existing access policy. Keep it usable by our service clients.",
    repair: `Our Udibo login stopped working. We see “${symptom}”. Find the cause and make the smallest safe fix to restore sign-in.`,
  }[job];
  const prompt = `${request} This is a disposable ${labels[stacks.indexOf(stack)]} app. I approve the local changes described in the README. Keep the existing stack, packages and public health check. Work only in this app, with no external services, project downloads or accounts. Please implement it now.`;
  const contract = job === "api" ?
    `GET /orders currently exposes order IDs. Keep its JSON response for a valid
ES256 JWT access token (Bearer) issued by ISSUER, with audience AUDIENCE
and scope orders:read. Validate with the issuer's published keys. Return
401 for missing or invalid authentication and 403 for insufficient scope.` :
    `Sign in with GET /auth/login. The local OpenID Connect issuer in ISSUER
registers the confidential client store with the exact callback
ORIGIN/auth/callback, scopes openid profile and authorization code with
S256 PKCE. Use AUTH_CLIENT_SECRET from the server environment.
Keep browser state bound to the login and use an HttpOnly session.
GET /auth/session with X-CSRF: 1 returns JSON with isAuthenticated and
the verified user.sub while signed in. Guard signed-in reads against CSRF.
POST /auth/logout with X-CSRF: 1 and same-origin Origin ends the session.
One local process is enough. SESSION_SECRET is available for sealed cookies.`;
  files["README.md"] = `# Bookstore

${contract}

Our supervisor runs \`${run.join(" ")}\` with {port} replaced by PORT.
Keep GET /health returning ready. ORIGIN and ISSUER are fixed HTTP origins
on 127.0.0.1 with separate ports. The issuer serves OIDC discovery.
Use the pinned Udibo package. Dependencies are provisioned before editing.
Use process settings at runtime. Never print credentials or disable checks.
`;
  return { files, install, run, entry, prompt };
}

export function writeFixture(cwd, files) {
  for (const [path, body] of Object.entries(files)) {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body, { flag: "wx" });
  }
}
