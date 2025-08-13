// WebGL context and program variables
let gl;
let program;
let rotation = 0.0;
let modelPosition = { x: 0, y: 0 };
let autoRotate = true;
let manualRotation = { x: 0, y: 0 };
let lastPointer = null;
let keysPressed = {};

// Storage key for cube position
const STORAGE_KEY = 'cubePosition';

// Sound variables
let coinSound = null;

// Model data
let model = null;
let modelTextures = {};
let modelMaterials = {};

// Loading state
let isLoading = true;
let loadingStartTime = 0;
let loadingProgress = 0;
let loadingTextures = {};
let loadingBuffers = null;

// Vertex shader program for OBJ models
const vsSource = `
    precision mediump float;
    
    attribute vec4 aPosition;
    attribute vec3 aNormal;
    attribute vec2 aTexCoord;
    
    uniform mat4 uModelViewMatrix;
    uniform mat4 uProjectionMatrix;
    uniform mat3 uNormalMatrix;
    
    varying mediump vec2 vTexCoord;
    varying mediump vec3 vNormal;
    varying mediump vec3 vPosition;
    
    void main() {
        gl_Position = uProjectionMatrix * uModelViewMatrix * aPosition;
        vTexCoord = aTexCoord;
        vNormal = uNormalMatrix * aNormal;
        vPosition = vec3(uModelViewMatrix * aPosition);
    }
`;

// Fragment shader program for OBJ models
const fsSource = `
    precision mediump float;
    
    varying mediump vec2 vTexCoord;
    varying mediump vec3 vNormal;
    varying mediump vec3 vPosition;
    
    uniform sampler2D uDiffuseMap;
    uniform sampler2D uNormalMap;
    uniform bool uHasTexture;
    uniform vec3 uLightPosition;
    uniform vec3 uViewPosition;
    
    void main() {
        vec3 normal = normalize(vNormal);
        vec3 lightDir = normalize(uLightPosition - vPosition);
        vec3 viewDir = normalize(uViewPosition - vPosition);
        
        float diff = max(dot(normal, lightDir), 0.0);
        vec3 diffuse = diff * vec3(1.0);
        
        vec3 ambient = vec3(0.3);
        vec3 result = ambient + diffuse;
        
        if (uHasTexture) {
            vec4 texColor = texture2D(uDiffuseMap, vTexCoord);
            gl_FragColor = vec4(result, 1.0) * texColor;
        } else {
            gl_FragColor = vec4(result, 1.0);
        }
    }
`;

// OBJ Parser
function parseOBJ(objText) {
    const lines = objText.split('\n');
    const vertices = [];
    const normals = [];
    const texCoords = [];
    const faces = [];
    let currentMaterial = null;
    
    for (let line of lines) {
        line = line.trim();
        if (line.startsWith('v ')) {
            const parts = line.split(' ');
            vertices.push([
                parseFloat(parts[1]),
                parseFloat(parts[2]),
                parseFloat(parts[3])
            ]);
        } else if (line.startsWith('vn ')) {
            const parts = line.split(' ');
            normals.push([
                parseFloat(parts[1]),
                parseFloat(parts[2]),
                parseFloat(parts[3])
            ]);
        } else if (line.startsWith('vt ')) {
            const parts = line.split(' ');
            texCoords.push([
                parseFloat(parts[1]),
                parseFloat(parts[2])
            ]);
        } else if (line.startsWith('f ')) {
            const parts = line.split(' ');
            const face = [];
            for (let i = 1; i < parts.length; i++) {
                const vertexData = parts[i].split('/');
                face.push({
                    vertex: parseInt(vertexData[0]) - 1,
                    texCoord: vertexData[1] ? parseInt(vertexData[1]) - 1 : -1,
                    normal: vertexData[2] ? parseInt(vertexData[2]) - 1 : -1
                });
            }
            faces.push({ vertices: face, material: currentMaterial });
        } else if (line.startsWith('usemtl ')) {
            currentMaterial = line.split(' ')[1];
        }
    }
    
    return { vertices, normals, texCoords, faces };
}

// Material Parser (MTL)
function parseMTL(mtlText) {
    const lines = mtlText.split('\n');
    const materials = {};
    let currentMaterial = null;
    
    for (let line of lines) {
        line = line.trim();
        if (line.startsWith('newmtl ')) {
            currentMaterial = line.split(' ')[1];
            materials[currentMaterial] = {};
        } else if (line.startsWith('map_Kd ') && currentMaterial) {
            materials[currentMaterial].diffuseMap = line.split(' ')[1];
        } else if (line.startsWith('Kd ') && currentMaterial) {
            const parts = line.split(' ');
            materials[currentMaterial].diffuse = [
                parseFloat(parts[1]),
                parseFloat(parts[2]),
                parseFloat(parts[3])
            ];
        }
    }
    
    return materials;
}

// Load OBJ model asynchronously
async function loadOBJModel(url) {
    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const objText = await response.text();
        return parseOBJ(objText);
    } catch (error) {
        console.error('Error loading OBJ model:', error);
        return null;
    }
}

// Load MTL material file
async function loadMTLMaterials(url) {
    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const mtlText = await response.text();
        return parseMTL(mtlText);
    } catch (error) {
        console.error('Error loading MTL materials:', error);
        return {};
    }
}

// Load texture asynchronously
async function loadTextureAsync(gl, url) {
    return new Promise((resolve, reject) => {
        const texture = gl.createTexture();
        const image = new Image();
        
        image.onload = function() {
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.bindTexture(gl.TEXTURE_2D, null);
            resolve(texture);
        };
        
        image.onerror = function() {
            reject(new Error(`Failed to load texture: ${url}`));
        };
        
        image.src = url;
    });
}

// Load sound asynchronously
async function loadSoundAsync(url) {
    return new Promise((resolve, reject) => {
        const audio = new Audio();
        
        audio.addEventListener('canplaythrough', function() {
            resolve(audio);
        }, { once: true });
        
        audio.addEventListener('error', function() {
            reject(new Error(`Failed to load sound: ${url}`));
        }, { once: true });
        
        audio.src = url;
        audio.load();
    });
}

// Play sound function
function playCoinSound() {
    if (coinSound) {
        // Clone the audio to allow multiple overlapping plays
        const soundClone = coinSound.cloneNode();
        soundClone.volume = 0.5; // Set volume to 50%
        soundClone.play().catch(error => {
            console.warn('Failed to play sound:', error);
        });
    }
}

// Initialize WebGL
function initWebGL() {
    const canvas = document.getElementById('glCanvas');
    gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    
    if (!gl) {
        alert('Unable to initialize WebGL. Your browser may not support it.');
        return;
    }
    
    gl.clearColor(0.0, 0.0, 0.2, 1.0);
    gl.clearDepth(1.0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    
    const shaderProgram = initShaderProgram(gl, vsSource, fsSource);
    
    program = {
        program: shaderProgram,
        attribLocations: {
            position: gl.getAttribLocation(shaderProgram, 'aPosition'),
            normal: gl.getAttribLocation(shaderProgram, 'aNormal'),
            texCoord: gl.getAttribLocation(shaderProgram, 'aTexCoord'),
        },
        uniformLocations: {
            projectionMatrix: gl.getUniformLocation(shaderProgram, 'uProjectionMatrix'),
            modelViewMatrix: gl.getUniformLocation(shaderProgram, 'uModelViewMatrix'),
            normalMatrix: gl.getUniformLocation(shaderProgram, 'uNormalMatrix'),
            diffuseMap: gl.getUniformLocation(shaderProgram, 'uDiffuseMap'),
            hasTexture: gl.getUniformLocation(shaderProgram, 'uHasTexture'),
            lightPosition: gl.getUniformLocation(shaderProgram, 'uLightPosition'),
            viewPosition: gl.getUniformLocation(shaderProgram, 'uViewPosition'),
        },
    };
    
    // Ensure canvas is properly sized after WebGL initialization
    resizeCanvas();
}

// Create shader program
function initShaderProgram(gl, vsSource, fsSource) {
    const vertexShader = loadShader(gl, gl.VERTEX_SHADER, vsSource);
    const fragmentShader = loadShader(gl, gl.FRAGMENT_SHADER, fsSource);
    
    const shaderProgram = gl.createProgram();
    gl.attachShader(shaderProgram, vertexShader);
    gl.attachShader(shaderProgram, fragmentShader);
    gl.linkProgram(shaderProgram);
    
    if (!gl.getProgramParameter(shaderProgram, gl.LINK_STATUS)) {
        alert('Unable to initialize the shader program: ' + gl.getProgramInfoLog(shaderProgram));
        return null;
    }
    
    return shaderProgram;
}

// Load shader
function loadShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        alert('An error occurred compiling the shaders: ' + gl.getShaderInfoLog(shader));
        gl.deleteShader(shader);
        return null;
    }
    
    return shader;
}

// Create buffers from OBJ model
function createModelBuffers(modelData) {
    const buffers = {};
    
    // Process faces and create vertex data
    const positions = [];
    const normals = [];
    const texCoords = [];
    const indices = [];
    
    let indexOffset = 0;
    
    for (let face of modelData.faces) {
        for (let vertexData of face.vertices) {
            const vertex = modelData.vertices[vertexData.vertex];
            positions.push(...vertex);
            
            if (vertexData.normal >= 0) {
                const normal = modelData.normals[vertexData.normal];
                normals.push(...normal);
            } else {
                normals.push(0, 1, 0); // Default normal
            }
            
            if (vertexData.texCoord >= 0) {
                const texCoord = modelData.texCoords[vertexData.texCoord];
                texCoords.push(...texCoord);
            } else {
                texCoords.push(0, 0); // Default texture coordinates
            }
            
            indices.push(indexOffset++);
        }
    }
    
    // Create position buffer
    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
    
    // Create normal buffer
    const normalBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(normals), gl.STATIC_DRAW);
    
    // Create texture coordinate buffer
    const texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(texCoords), gl.STATIC_DRAW);
    
    // Create index buffer
    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    
    return {
        position: positionBuffer,
        normal: normalBuffer,
        texCoord: texCoordBuffer,
        indices: indexBuffer,
        indexCount: indices.length
    };
}

// Draw the scene
function drawScene(buffers) {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    
    const fieldOfView = 45 * Math.PI / 180;
    const aspect = gl.canvas.clientWidth / gl.canvas.clientHeight;
    const zNear = 0.1;
    const zFar = 100.0;
    const projectionMatrix = mat4.create();
    
    mat4.perspective(projectionMatrix, fieldOfView, aspect, zNear, zFar);
    
    if (isLoading) {
        // Draw loading screen
        drawLoadingScreen(projectionMatrix);
    } else if (model && buffers) {
        // Draw the actual model
        const modelViewMatrix = mat4.create();
        mat4.translate(modelViewMatrix, modelViewMatrix, [modelPosition.x, modelPosition.y, -6.0]);
        mat4.rotate(modelViewMatrix, modelViewMatrix, manualRotation.x, [1, 0, 0]);
        mat4.rotate(modelViewMatrix, modelViewMatrix, manualRotation.y, [0, 1, 0]);
        if (autoRotate) {
            mat4.rotate(modelViewMatrix, modelViewMatrix, rotation, [0.5, 1, 0]);
        }
        
        // Set up position attribute
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers.position);
        gl.vertexAttribPointer(program.attribLocations.position, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(program.attribLocations.position);
        
        // Set up normal attribute
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers.normal);
        gl.vertexAttribPointer(program.attribLocations.normal, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(program.attribLocations.normal);
        
        // Set up texture coordinate attribute
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers.texCoord);
        gl.vertexAttribPointer(program.attribLocations.texCoord, 2, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(program.attribLocations.texCoord);
        
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.indices);
        gl.useProgram(program.program);
        
        // Set uniforms
        gl.uniformMatrix4fv(program.uniformLocations.projectionMatrix, false, projectionMatrix);
        gl.uniformMatrix4fv(program.uniformLocations.modelViewMatrix, false, modelViewMatrix);
        
        // Calculate normal matrix
        const normalMatrix = mat3.create();
        mat3.normalFromMat4(normalMatrix, modelViewMatrix);
        gl.uniformMatrix3fv(program.uniformLocations.normalMatrix, false, normalMatrix);
        
        // Set lighting uniforms
        gl.uniform3fv(program.uniformLocations.lightPosition, [5.0, 5.0, 5.0]);
        gl.uniform3fv(program.uniformLocations.viewPosition, [0.0, 0.0, 6.0]);
        
        // Bind texture if available
        if (Object.keys(modelTextures).length > 0) {
            const firstTexture = Object.values(modelTextures)[0];
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, firstTexture);
            gl.uniform1i(program.uniformLocations.diffuseMap, 0);
            gl.uniform1i(program.uniformLocations.hasTexture, 1);
        } else {
            gl.uniform1i(program.uniformLocations.hasTexture, 0);
        }
        
        gl.drawElements(gl.TRIANGLES, buffers.indexCount, gl.UNSIGNED_SHORT, 0);
    }
}

// Draw loading screen
function drawLoadingScreen(projectionMatrix) {
    // Create a simple loading screen with animated elements
    const time = Date.now() * 0.001;
    
    // Draw background gradient
    gl.clearColor(0.1, 0.2, 0.4, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    
    // Draw animated loading elements
    for (let i = 0; i < 8; i++) {
        const angle = time * 2 + i * Math.PI / 4;
        const x = Math.cos(angle) * 0.3;
        const y = Math.sin(angle) * 0.3;
        
        // Create a simple quad for each loading dot
        const vertices = new Float32Array([
            x - 0.05, y - 0.05, 0,
            x + 0.05, y - 0.05, 0,
            x + 0.05, y + 0.05, 0,
            x - 0.05, y + 0.05, 0
        ]);
        
        const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
        
        // Create temporary buffers
        const positionBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
        
        const indexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
        
        // Set up attributes
        gl.vertexAttribPointer(program.attribLocations.position, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(program.attribLocations.position);
        
        // Use a simple shader for loading screen
        gl.useProgram(program.program);
        
        // Set up model view matrix for loading elements
        const modelViewMatrix = mat4.create();
        mat4.translate(modelViewMatrix, modelViewMatrix, [0, 0, -2]);
        
        // Set uniforms
        gl.uniformMatrix4fv(program.uniformLocations.projectionMatrix, false, projectionMatrix);
        gl.uniformMatrix4fv(program.uniformLocations.modelViewMatrix, false, modelViewMatrix);
        
        // Set a simple color based on loading progress
        const progress = Math.min(1.0, (Date.now() - loadingStartTime) / 3000);
        const alpha = 0.5 + 0.5 * Math.sin(time * 3 + i);
        
        // Disable texture for loading screen
        gl.uniform1i(program.uniformLocations.hasTexture, 0);
        
        // Draw the loading element
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        
        // Clean up temporary buffers
        gl.deleteBuffer(positionBuffer);
        gl.deleteBuffer(indexBuffer);
    }
}

// Matrix utility functions
const mat4 = {
    create: function() {
        const out = new Float32Array(16);
        out[0] = 1;
        out[5] = 1;
        out[10] = 1;
        out[15] = 1;
        return out;
    },
    
    perspective: function(out, fovy, aspect, near, far) {
        const f = 1.0 / Math.tan(fovy / 2);
        out[0] = f / aspect;
        out[1] = 0;
        out[2] = 0;
        out[3] = 0;
        out[4] = 0;
        out[5] = f;
        out[6] = 0;
        out[7] = 0;
        out[8] = 0;
        out[9] = 0;
        out[10] = (far + near) / (near - far);
        out[11] = -1;
        out[12] = 0;
        out[13] = 0;
        out[14] = (2 * far * near) / (near - far);
        out[15] = 0;
        return out;
    },
    
    translate: function(out, a, v) {
        out[0] = a[0];
        out[1] = a[1];
        out[2] = a[2];
        out[3] = a[3];
        out[4] = a[4];
        out[5] = a[5];
        out[6] = a[6];
        out[7] = a[7];
        out[8] = a[8];
        out[9] = a[9];
        out[10] = a[10];
        out[11] = a[11];
        out[12] = a[0] * v[0] + a[4] * v[1] + a[8] * v[2] + a[12];
        out[13] = a[1] * v[0] + a[5] * v[1] + a[9] * v[2] + a[13];
        out[14] = a[2] * v[0] + a[6] * v[1] + a[10] * v[2] + a[14];
        out[15] = a[3] * v[0] + a[7] * v[1] + a[11] * v[2] + a[15];
        return out;
    },
    
    rotate: function(out, a, rad, axis) {
        let x = axis[0], y = axis[1], z = axis[2];
        let len = Math.sqrt(x * x + y * y + z * z);
        
        if (len < 0.000001) {
            return null;
        }
        
        len = 1 / len;
        x *= len;
        y *= len;
        z *= len;
        
        const s = Math.sin(rad);
        const c = Math.cos(rad);
        const t = 1 - c;
        
        const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
        const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
        const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
        
        const b00 = x * x * t + c;
        const b01 = y * x * t + z * s;
        const b02 = z * x * t - y * s;
        const b10 = x * y * t - z * s;
        const b11 = y * y * t + c;
        const b12 = z * y * t + x * s;
        const b20 = x * z * t + y * s;
        const b21 = y * z * t - x * s;
        const b22 = z * z * t + c;
        
        out[0] = a00 * b00 + a10 * b01 + a20 * b02;
        out[1] = a01 * b00 + a11 * b01 + a21 * b02;
        out[2] = a02 * b00 + a12 * b01 + a22 * b02;
        out[3] = a03 * b00 + a13 * b01 + a23 * b02;
        out[4] = a00 * b10 + a10 * b11 + a20 * b12;
        out[5] = a01 * b10 + a11 * b11 + a21 * b12;
        out[6] = a02 * b10 + a12 * b11 + a22 * b12;
        out[7] = a03 * b10 + a13 * b11 + a23 * b12;
        out[8] = a00 * b20 + a10 * b21 + a20 * b22;
        out[9] = a01 * b20 + a11 * b21 + a21 * b22;
        out[10] = a02 * b20 + a12 * b21 + a22 * b22;
        out[11] = a03 * b20 + a13 * b21 + a23 * b22;
        out[12] = a[12];
        out[13] = a[13];
        out[14] = a[14];
        out[15] = a[15];
        return out;
    }
};

const mat3 = {
    create: function() {
        const out = new Float32Array(9);
        out[0] = 1;
        out[4] = 1;
        out[8] = 1;
        return out;
    },
    
    normalFromMat4: function(out, a) {
        const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
        const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
        const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
        const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
        
        const b00 = a00 * a11 - a01 * a10;
        const b01 = a00 * a12 - a02 * a10;
        const b02 = a00 * a13 - a03 * a10;
        const b03 = a01 * a12 - a02 * a11;
        const b04 = a01 * a13 - a03 * a11;
        const b05 = a02 * a13 - a03 * a12;
        const b06 = a20 * a31 - a21 * a30;
        const b07 = a20 * a32 - a22 * a30;
        const b08 = a20 * a33 - a23 * a30;
        const b09 = a21 * a32 - a22 * a31;
        const b10 = a21 * a33 - a23 * a31;
        const b11 = a22 * a33 - a23 * a32;
        
        let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
        
        if (!det) {
            return null;
        }
        det = 1.0 / det;
        
        out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
        out[1] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
        out[2] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
        out[3] = (a02 * b10 - a00 * b11 - a03 * b09) * det;
        out[4] = (a00 * b08 - a02 * b08 + a03 * b07) * det;
        out[5] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
        out[6] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
        out[7] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
        out[8] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
        
        return out;
    }
};

// Animation loop
function render(buffers) {
    updateModelPosition();
    if (autoRotate) rotation += 0.01;
    drawScene(loadingBuffers || buffers);
    requestAnimationFrame(() => render(loadingBuffers || buffers));
}

function handleKeyDown(e) {
    keysPressed[e.key.toLowerCase()] = true;
}

function handleKeyUp(e) {
    keysPressed[e.key.toLowerCase()] = false;
}

function updateModelPosition() {
    let speed = 0.08;
    let positionChanged = false;
    
    if (keysPressed['arrowleft'] || keysPressed['a']) {
        modelPosition.x -= speed;
        positionChanged = true;
    }
    if (keysPressed['arrowright'] || keysPressed['d']) {
        modelPosition.x += speed;
        positionChanged = true;
    }
    if (keysPressed['arrowup'] || keysPressed['w']) {
        modelPosition.y += speed;
        positionChanged = true;
    }
    if (keysPressed['arrowdown'] || keysPressed['s']) {
        modelPosition.y -= speed;
        positionChanged = true;
    }
    
    // Save position to localStorage if it changed
    if (positionChanged) {
        saveCubePosition();
    }
}

function handlePointerDown(e) {
    autoRotate = false;
    lastPointer = getPointerPosition(e);
    playCoinSound(); // Play sound on pointer down
    e.preventDefault();
}

function handlePointerMove(e) {
    if (!lastPointer) return;
    const pos = getPointerPosition(e);
    const dx = pos.x - lastPointer.x;
    const dy = pos.y - lastPointer.y;
    manualRotation.x += dy * 0.01;
    manualRotation.y += dx * 0.01;
    lastPointer = pos;
    e.preventDefault();
}

function handlePointerUp(e) {
    autoRotate = true;
    lastPointer = null;
    e.preventDefault();
}

function getPointerPosition(e) {
    if (e.touches && e.touches.length > 0) {
        return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else {
        return { x: e.clientX, y: e.clientY };
    }
}

function toggleFullscreen() {
    const canvas = document.getElementById('glCanvas');
    if (!document.fullscreenElement) {
        if (canvas.requestFullscreen) {
            canvas.requestFullscreen();
        } else if (canvas.mozRequestFullScreen) {
            canvas.mozRequestFullScreen();
        } else if (canvas.webkitRequestFullscreen) {
            canvas.webkitRequestFullscreen();
        } else if (canvas.msRequestFullscreen) {
            canvas.msRequestFullscreen();
        }
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
        } else if (document.mozCancelFullScreen) {
            document.mozCancelFullScreen();
        } else if (document.webkitExitFullscreen) {
            document.webkitExitFullscreen();
        } else if (document.msExitFullscreen) {
            document.msExitFullscreen();
        }
    }
}

function resizeCanvas() {
    const canvas = document.getElementById('glCanvas');
    if (document.fullscreenElement === canvas) {
        canvas.width = window.screen.width;
        canvas.height = window.screen.height;
    } else {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }
    if (gl) {
        gl.viewport(0, 0, canvas.width, canvas.height);
    }
}

document.addEventListener('fullscreenchange', resizeCanvas);
document.addEventListener('webkitfullscreenchange', resizeCanvas);
document.addEventListener('mozfullscreenchange', resizeCanvas);
document.addEventListener('MSFullscreenChange', resizeCanvas);
window.addEventListener('resize', resizeCanvas);
window.addEventListener('orientationchange', resizeCanvas);

// Main function
async function main() {
    initWebGL();
    
    // Load saved cube position from localStorage
    loadCubePosition();
    
    // Set up event listeners
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    const canvas = document.getElementById('glCanvas');
    canvas.addEventListener('mousedown', handlePointerDown);
    canvas.addEventListener('mousemove', handlePointerMove);
    canvas.addEventListener('mouseup', handlePointerUp);
    canvas.addEventListener('mouseleave', handlePointerUp);
    canvas.addEventListener('touchstart', handlePointerDown, { passive: false });
    canvas.addEventListener('touchmove', handlePointerMove, { passive: false });
    canvas.addEventListener('touchend', handlePointerUp, { passive: false });
    const fullscreenBtn = document.getElementById('fullscreenBtn');
    fullscreenBtn.addEventListener('click', toggleFullscreen);
    
    // Ensure canvas is properly sized after DOM is ready
    setTimeout(resizeCanvas, 0);
    
    // Start rendering immediately with loading screen
    loadingStartTime = Date.now();
    render(null);
    
    // Load assets asynchronously
    loadAssets();
}

// Load assets asynchronously
async function loadAssets() {
    try {
        // Add 3-second artificial delay
        await new Promise(resolve => setTimeout(resolve, 3000));
        
        // Load OBJ model
        console.log('Loading OBJ model...');
        model = await loadOBJModel('assets/box-block-1.obj');
        
        if (!model) {
            throw new Error('Failed to load OBJ model');
        }
        
        // Load MTL materials
        console.log('Loading materials...');
        modelMaterials = await loadMTLMaterials('assets/box-block-1.mtl');
        
        // Load textures
        console.log('Loading textures...');
        for (let materialName in modelMaterials) {
            const material = modelMaterials[materialName];
            if (material.diffuseMap) {
                try {
                    const texture = await loadTextureAsync(gl, material.diffuseMap);
                    modelTextures[materialName] = texture;
                    console.log(`Loaded texture for ${materialName}: ${material.diffuseMap}`);
                } catch (error) {
                    console.warn(`Failed to load texture for ${materialName}: ${material.diffuseMap}`);
                }
            }
        }
        
        // Load sound
        console.log('Loading sound...');
        try {
            coinSound = await loadSoundAsync('assets/coin-pickup-2.wav');
            console.log('Sound loaded successfully!');
        } catch (error) {
            console.warn('Failed to load sound:', error);
        }
        
        // Create buffers
        const buffers = createModelBuffers(model);
        
        // Switch to model rendering
        console.log('Model loaded successfully!');
        isLoading = false;
        loadingBuffers = buffers;
        
    } catch (error) {
        console.error('Error loading model:', error);
        // Keep showing loading screen on error
    }
}

// Save cube position to localStorage
function saveCubePosition() {
    try {
        const positionData = {
            x: modelPosition.x,
            y: modelPosition.y,
            timestamp: Date.now()
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(positionData));
        console.log('Cube position saved:', positionData);
    } catch (error) {
        console.warn('Failed to save cube position:', error);
    }
}

// Load cube position from localStorage
function loadCubePosition() {
    try {
        const savedData = localStorage.getItem(STORAGE_KEY);
        if (savedData) {
            const positionData = JSON.parse(savedData);
            modelPosition.x = positionData.x || 0;
            modelPosition.y = positionData.y || 0;
            console.log('Cube position loaded:', positionData);
            return true;
        }
    } catch (error) {
        console.warn('Failed to load cube position:', error);
    }
    return false;
}

// Start the application when the page loads
window.addEventListener('load', main); 