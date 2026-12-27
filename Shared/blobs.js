const { BlobServiceClient } = require("@azure/storage-blob");

let service;

function blobService() {
    if (!service) service = BlobServiceClient.fromConnectionString(process.env.AzureWebJobsStorage);
    return service;
}

function container(name) {
    return blobService().getContainerClient(name);
}

module.exports = { blobService, container };
