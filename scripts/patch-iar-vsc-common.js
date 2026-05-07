#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const targetPath = path.join(
    process.cwd(),
    "node_modules",
    "iar-vsc-common",
    "dist",
    "thrift",
    "thriftServiceRegistryProcess.js",
);

if (!fs.existsSync(targetPath)) {
    console.warn(`[patch-iar-vsc-common] Skip: file not found: ${targetPath}`);
    process.exit(0);
}

const oldSnippet = `// Waits for a service registry location file to appear, then reads it.
function waitForServiceRegistryLocationFile(locationFilePath) {
    let resolved = false;
    return new Promise(resolve => {
        // Start watching for the registry file
        Fs.watch(Path.dirname(locationFilePath), undefined, (type, fileName) => {
            // When the file has been created, read the location of the registry
            if (!resolved && (type === "rename") && fileName === Path.basename(locationFilePath)) {
                // Find the location of the service registry
                const locSerialized = Fs.readFileSync(locationFilePath);
                // These concats are a hack to create a valid thrift message. The thrift library seems unable to deserialize just a struct (at least for the json protocol)
                // Once could also do JSON.parse and manually convert it to a ServiceLocation, but this is arguably more robust
                const transport = new Thrift.TFramedTransport(Buffer.concat([Buffer.from("[1,0,0,0,"), locSerialized, Buffer.from("]")]));
                const prot = new Thrift.TJSONProtocol(transport);
                prot.readMessageBegin();
                const location = new ServiceRegistry_types_1.ServiceLocation();
                location.read(prot);
                prot.readMessageEnd();
                resolved = true;
                resolve(location);
            }
        });
    });
}`;

const newSnippet = `// Reads and parses the service registry location file.
function readLocationFile(locationFilePath) {
    const locSerialized = Fs.readFileSync(locationFilePath);
    const transport = new Thrift.TFramedTransport(Buffer.concat([Buffer.from("[1,0,0,0,"), locSerialized, Buffer.from("]")]));
    const prot = new Thrift.TJSONProtocol(transport);
    prot.readMessageBegin();
    const location = new ServiceRegistry_types_1.ServiceLocation();
    location.read(prot);
    prot.readMessageEnd();
    return location;
}
// Waits for a service registry location file to appear, then reads it.
// Uses both fs.watch and polling as fallback (fs.watch can be unreliable
// on Windows with some antivirus software).
function waitForServiceRegistryLocationFile(locationFilePath) {
    let resolved = false;
    return new Promise(resolve => {
        const doResolve = () => {
            if (resolved)
                return;
            resolved = true;
            if (pollInterval)
                clearInterval(pollInterval);
            try {
                watcher?.close();
            } catch (_) { }
            resolve(readLocationFile(locationFilePath));
        };
        // Primary: fs.watch
        let watcher;
        try {
            watcher = Fs.watch(Path.dirname(locationFilePath), undefined, (type, fileName) => {
                if (!resolved && (type === "rename") && fileName === Path.basename(locationFilePath)) {
                    doResolve();
                }
            });
        } catch (_) { }
        // Fallback: poll every 500ms
        const pollInterval = setInterval(() => {
            if (!resolved && Fs.existsSync(locationFilePath)) {
                doResolve();
            }
        }, 500);
    });
}`;

const content = fs.readFileSync(targetPath, "utf8");
if (content.includes("Uses both fs.watch and polling as fallback")) {
    console.log("[patch-iar-vsc-common] Already patched");
    process.exit(0);
}

if (!content.includes(oldSnippet)) {
    console.warn("[patch-iar-vsc-common] Skip: expected snippet not found (dependency changed?)");
    process.exit(0);
}

const patched = content.replace(oldSnippet, newSnippet);
fs.writeFileSync(targetPath, patched, "utf8");
console.log("[patch-iar-vsc-common] Patched successfully");
