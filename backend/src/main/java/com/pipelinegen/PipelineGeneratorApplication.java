package com.pipelinegen;

import com.pipelinegen.analyzer.CloneWorker;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class PipelineGeneratorApplication {

    public static void main(String[] args) {
        if (args.length == 6 && CloneWorker.MODE.equals(args[0])) {
            CloneWorker.run(args);
            return;
        }
        SpringApplication.run(PipelineGeneratorApplication.class, args);
    }
}
