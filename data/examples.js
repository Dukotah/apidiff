/**
 * examples.js — Built-in example spec pairs, loadable in one click.
 * Data only; no DOM. Kept as raw strings so the UI can drop them straight
 * into the editors and users can see exactly what real specs look like.
 */

const petstoreV1 = `openapi: 3.0.3
info:
  title: Petstore
  version: 1.0.0
paths:
  /pets:
    get:
      operationId: listPets
      summary: List all pets
      tags: [pets]
      parameters:
        - name: limit
          in: query
          required: false
          schema:
            type: integer
      responses:
        '200':
          description: A list of pets
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/Pet'
    post:
      operationId: createPet
      summary: Create a pet
      tags: [pets]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/NewPet'
      responses:
        '201':
          description: Created
  /pets/{petId}:
    get:
      operationId: getPet
      summary: Get a pet by id
      tags: [pets]
      parameters:
        - name: petId
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: A pet
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'
        '404':
          description: Not found
components:
  schemas:
    Pet:
      type: object
      required: [id, name]
      properties:
        id:
          type: string
        name:
          type: string
        tag:
          type: string
        status:
          type: string
          enum: [available, pending, sold]
    NewPet:
      type: object
      required: [name]
      properties:
        name:
          type: string
        tag:
          type: string
`;

const petstoreV2 = `openapi: 3.0.3
info:
  title: Petstore
  version: 2.0.0
paths:
  /pets:
    get:
      operationId: listPets
      summary: List all pets (paginated)
      tags: [pets]
      parameters:
        - name: limit
          in: query
          required: false
          schema:
            type: integer
        - name: cursor
          in: query
          required: true
          schema:
            type: string
      responses:
        '200':
          description: A page of pets
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/Pet'
    post:
      operationId: createPet
      summary: Create a pet
      tags: [pets]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/NewPet'
      responses:
        '201':
          description: Created
  /pets/{petId}:
    get:
      operationId: getPet
      summary: Get a pet by id
      tags: [pets]
      parameters:
        - name: petId
          in: path
          required: true
          schema:
            type: integer
      responses:
        '200':
          description: A pet
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'
components:
  securitySchemes:
    apiKey:
      type: apiKey
      in: header
      name: X-API-Key
  schemas:
    Pet:
      type: object
      required: [id, name]
      properties:
        id:
          type: string
        name:
          type: string
        status:
          type: string
          enum: [available, sold]
    NewPet:
      type: object
      required: [name, species]
      properties:
        name:
          type: string
        species:
          type: string
        tag:
          type: string
`;

const swagger2 = `{
  "swagger": "2.0",
  "info": { "title": "Legacy API", "version": "1.0" },
  "basePath": "/api/v1",
  "definitions": {
    "User": {
      "type": "object",
      "required": ["id", "email"],
      "properties": {
        "id": { "type": "integer" },
        "email": { "type": "string" },
        "name": { "type": "string" }
      }
    }
  },
  "paths": {
    "/users/{id}": {
      "get": {
        "operationId": "getUser",
        "parameters": [
          { "name": "id", "in": "path", "required": true, "type": "integer" }
        ],
        "responses": {
          "200": {
            "description": "ok",
            "schema": { "$ref": "#/definitions/User" }
          }
        }
      }
    }
  }
}`;

const openapi3equivalent = `openapi: 3.0.3
info:
  title: Legacy API
  version: 2.0
components:
  schemas:
    User:
      type: object
      required: [id, email]
      properties:
        id:
          type: integer
        email:
          type: string
        name:
          type: string
        createdAt:
          type: string
          format: date-time
paths:
  /api/v1/users/{id}:
    get:
      operationId: getUser
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: integer
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/User'
`;

const identicalSpec = `openapi: 3.0.3
info:
  title: Stable API
  version: 1.0.0
paths:
  /health:
    get:
      operationId: health
      responses:
        '200':
          description: OK
`;

export const EXAMPLES = [
  {
    id: 'petstore',
    name: 'Petstore v1 → v2',
    blurb: 'A realistic version bump with several seeded breaking changes.',
    old: petstoreV1,
    new: petstoreV2,
  },
  {
    id: 'swagger-migration',
    name: 'Swagger 2.0 → OpenAPI 3',
    blurb: 'The same API migrated across dialects — mostly additive.',
    old: swagger2,
    new: openapi3equivalent,
  },
  {
    id: 'identical',
    name: 'Identical specs',
    blurb: 'Two copies of the same spec — expect zero changes.',
    old: identicalSpec,
    new: identicalSpec,
  },
];
